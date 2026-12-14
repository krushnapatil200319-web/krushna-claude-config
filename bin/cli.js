#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const TEMPLATE = path.join(__dirname, "..", "template");
const MEMORY_OWNER = "memory";
const EXCLUDE_LINES = [".claude/", "CLAUDE.md"];
const USAGE = [
  "Usage: npx krushna-claude-config [global | workspace] [--force]",
  "       npx krushna-claude-config uninstall [global | workspace]",
  "",
  "  (nothing)   set up the project in this folder",
  "  global      set up once for every project on this computer (~/.claude)",
  "  workspace   set up a folder that holds several repos: CLAUDE.md, STATUS.md, docs/",
].join("\n");

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(USAGE);
  process.exit(0);
}
const command = args.includes("uninstall") ? "uninstall" : "install";
const force = args.includes("--force");
const targets = args.filter((a) => a === "global" || a === "workspace");
const target = targets[0] || "project";
const unknown = args.filter((a) => !["uninstall", "--force", "global", "workspace"].includes(a));
if (unknown.length || targets.length > 1 || (command === "uninstall" && force)) {
  console.error("Unknown option: " + (unknown.join(" ") || (targets.length > 1 ? targets.join(" ") : "--force")) + "\n" + USAGE);
  process.exit(1);
}

// Windows paths differ only by case between shells ("c:\" vs "C:\")
const normalize = (p) => path.resolve(p).replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);

const cwd = normalize(process.cwd());
const home = normalize(os.homedir());

// Claude Code keys a project by its git repo: every subfolder and worktree shares the main checkout's memory.
// Outside a git repo it uses the folder Claude is started in.
function findRoots() {
  let out;
  try {
    out = execFileSync("git", ["rev-parse", "--show-toplevel", "--git-common-dir", "--git-path", "info/exclude"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, LC_ALL: "C" },
    });
  } catch (err) {
    if (err.code === "ENOENT") {
      console.warn("git is not installed: treating this folder as the project.");
      return { projectRoot: cwd, memoryRoot: cwd, exclude: null };
    }
    const stderr = String(err.stderr || err.message).trim();
    if (/not a git repository \(or any (of the )?parent/i.test(stderr)) return { projectRoot: cwd, memoryRoot: cwd, exclude: null };
    console.error("Could not read the git repo here:\n" + stderr);
    process.exit(1);
  }
  const [top, common, exclude] = out.split(/\r?\n/);
  if (!top || !common || !exclude) {
    console.error("Could not read the git repo here: git rev-parse returned:\n" + out);
    process.exit(1);
  }
  const projectRoot = normalize(top);
  const commonDir = path.resolve(cwd, common);
  // A linked worktree's common dir is <main checkout>/.git; a submodule's is not, so it keeps its own root
  const memoryRoot = path.basename(commonDir) === ".git" ? normalize(path.dirname(commonDir)) : projectRoot;
  return { projectRoot, memoryRoot, exclude: path.resolve(cwd, exclude) };
}

function insideGitRepo(dir) {
  while (!fs.existsSync(path.join(dir, ".git"))) {
    if (dir === path.dirname(dir)) return false;
    dir = path.dirname(dir);
  }
  return true;
}

const claudeHome = path.join(home, ".claude");
const globalManifest = path.join(claudeHome, "krushna-claude-config.json");
const { projectRoot, memoryRoot, exclude } =
  target === "global"
    ? { projectRoot: claudeHome, memoryRoot: claudeHome, exclude: null }
    : target === "workspace"
      ? { projectRoot: cwd, memoryRoot: cwd, exclude: null }
      : findRoots();
if (target === "workspace" && command === "install" && insideGitRepo(cwd)) {
  console.error("This folder is inside a git repo, so your notes could be pushed. Run this in the folder that holds your repos.");
  process.exit(1);
}
if (samePath(projectRoot, home) || samePath(projectRoot, path.parse(projectRoot).root)) {
  console.error("Refusing to run in your home or root folder. cd into a project first.");
  process.exit(1);
}

// Claude Code's folder for this project: every non-alphanumeric character becomes "-"
const projectDir = target === "global" ? claudeHome : path.join(claudeHome, "projects", memoryRoot.replace(/[^a-zA-Z0-9]/g, "-"));
const memoryDest = path.join(projectDir, "memory");
const manifestPath =
  target === "global" ? globalManifest : path.join(projectDir, target === "workspace" ? "krushna-claude-workspace.json" : "krushna-claude-config.json");

const hashOf = (content) => crypto.createHash("sha256").update(content).digest("hex");
const sha256 = (file) => hashOf(fs.readFileSync(file));

function readManifest() {
  if (!fs.existsSync(manifestPath)) return { files: {}, excludeAdded: [] };
  return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
}

function writeManifest(manifest) {
  fs.mkdirSync(projectDir, { recursive: true });
  const tmp = manifestPath + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2));
  fs.renameSync(tmp, manifestPath);
}

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

// What to write, where it goes, and which checkout owns it (memory is shared by all checkouts)
function plan() {
  const projectTemplate = path.join(TEMPLATE, "project");
  const memoryTemplate = path.join(TEMPLATE, "memory");
  const read = (...parts) => fs.readFileSync(path.join(...parts));

  if (target === "workspace") {
    const workspaceTemplate = path.join(TEMPLATE, "workspace");
    return listFiles(workspaceTemplate).map((from) => ({
      content: read(from),
      to: path.join(projectRoot, path.relative(workspaceTemplate, from)),
      owner: projectRoot,
    }));
  }

  if (target === "global") {
    const rules = read(projectTemplate, "CLAUDE.md") + "\n---\n\n" + read(memoryTemplate, "MEMORY.md");
    const dotClaude = path.join(projectTemplate, "dot-claude");
    const toHome = listFiles(dotClaude).map((from) => ({
      // Commands run from any repo, so they must point at the checklists in the home folder
      content: Buffer.from(read(from).toString("utf8").replace(/`\.claude\/review\//g, "`~/.claude/review/")),
      to: path.join(projectRoot, path.relative(dotClaude, from)),
      owner: projectRoot,
    }));
    return [{ content: Buffer.from(rules), to: path.join(projectRoot, "CLAUDE.md"), owner: projectRoot }, ...toHome];
  }

  const toProject = listFiles(projectTemplate).map((from) => {
    const rel = path.relative(projectTemplate, from).split(path.sep);
    if (rel[0] === "dot-claude") rel[0] = ".claude";
    return { content: read(from), to: path.join(projectRoot, ...rel), owner: projectRoot };
  });
  const toMemory = listFiles(memoryTemplate).map((from) => ({
    content: read(from),
    to: path.join(memoryDest, path.relative(memoryTemplate, from)),
    owner: MEMORY_OWNER,
  }));
  return [...toProject, ...toMemory];
}

function install() {
  const manifest = readManifest();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const kept = [];

  console.log("Setting up: " + projectRoot);
  if (target === "project" && fs.existsSync(globalManifest)) {
    console.log("Note: the rules are already installed for every project (global). Installing them here too loads them twice.");
  }
  if (target === "project" && !samePath(cwd, projectRoot)) console.log("(you ran this from a subfolder; installing at the repo root)");
  for (const { content, to, owner } of plan()) {
    const entry = manifest.files[to];
    const exists = fs.existsSync(to);
    const ours = exists && entry && sha256(to) === entry.hash;
    const same = exists && sha256(to) === hashOf(content);

    if (exists && same) {
      console.log("  = up to date: " + to);
      continue;
    }
    if (exists && !ours && !force) {
      kept.push(to);
      console.log("  - exists, skipped: " + to);
      continue;
    }

    let backup = entry ? entry.backup : null;
    if (exists && !ours) {
      const bak = to + ".bak-" + stamp;
      fs.copyFileSync(to, bak);
      if (!backup) backup = bak;
      console.log("  ! backed up: " + bak);
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, content);
    manifest.files[to] = { hash: sha256(to), backup, owner };
    writeManifest(manifest);
    console.log("  + " + to);
  }

  if (exclude) {
    fs.mkdirSync(path.dirname(exclude), { recursive: true });
    const current = fs.existsSync(exclude) ? fs.readFileSync(exclude, "utf8").split(/\r?\n/) : [];
    const add = EXCLUDE_LINES.filter((line) => !current.includes(line));
    if (add.length) {
      const prefix = current.length && current[current.length - 1] !== "" ? "\n" : "";
      fs.appendFileSync(exclude, prefix + add.join("\n") + "\n");
      manifest.excludeAdded = [...new Set([...(manifest.excludeAdded || []), ...add])];
    }
    writeManifest(manifest);
    console.log("\nHidden from git via " + exclude + " (files git already tracks stay tracked).");
  } else {
    writeManifest(manifest);
    if (target === "project") console.log("\nNot a git repo: .claude/ and CLAUDE.md were NOT hidden from git.");
  }

  if (kept.length) console.log("\n" + kept.length + " existing file(s) left as they were. Re-run with --force to replace them (originals are backed up).");
  const next = {
    project: "Start Claude Code here with: claude",
    global: "Every project on this computer now uses these rules.",
    workspace: "Fill in CLAUDE.md, then start Claude Code from this folder so all the repos share one memory.",
  }[target];
  console.log("\nDone. " + next + "\nRemove later with: npx krushna-claude-config uninstall" + (target === "project" ? "" : " " + target));
}

function removeEmptyDirs(dir, stopAt) {
  while (dir.startsWith(stopAt) && dir !== stopAt && fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
    fs.rmdirSync(dir);
    dir = path.dirname(dir);
  }
}

function uninstall() {
  const manifest = readManifest();
  const entries = Object.entries(manifest.files);
  const mine = entries.filter(([, e]) => e.owner !== MEMORY_OWNER && samePath(e.owner, projectRoot));
  const otherCheckouts = [...new Set(entries.filter(([, e]) => e.owner !== MEMORY_OWNER && !samePath(e.owner, projectRoot)).map(([, e]) => e.owner))];
  if (!entries.length || (!mine.length && otherCheckouts.length)) {
    console.log("Nothing installed by krushna-claude-config in " + projectRoot);
    return;
  }
  // Memory is shared with other worktrees of this repo, so it goes only with the last checkout
  const memory = otherCheckouts.length ? [] : entries.filter(([, e]) => e.owner === MEMORY_OWNER);
  const modified = [];

  console.log("Removing from: " + projectRoot);
  for (const [file, { hash, backup, owner }] of [...mine, ...memory]) {
    if (fs.existsSync(file) && sha256(file) !== hash) {
      modified.push(file);
      console.log("  ~ you changed it, kept: " + file);
    } else {
      if (fs.existsSync(file)) fs.unlinkSync(file);
      if (backup && fs.existsSync(backup)) {
        fs.renameSync(backup, file);
        console.log("  < restored your original: " + file);
      } else {
        console.log("  x " + file);
      }
    }
    if (modified.includes(file) && backup && fs.existsSync(backup)) console.log("    your original is still at: " + backup);
    removeEmptyDirs(path.dirname(file), owner === MEMORY_OWNER ? projectDir : owner);
    delete manifest.files[file];
    writeManifest(manifest);
  }

  if (otherCheckouts.length) {
    console.log("\nKept the shared memory and git exclude lines: still used by " + otherCheckouts.join(", "));
  } else {
    // The exclude file is shared by every worktree, so our lines go only with the last checkout
    if (exclude && fs.existsSync(exclude) && (manifest.excludeAdded || []).length) {
      const lines = fs.readFileSync(exclude, "utf8").split(/\r?\n/);
      fs.writeFileSync(exclude, lines.filter((line) => !manifest.excludeAdded.includes(line)).join("\n"));
      console.log("\nRemoved our lines from " + exclude);
    }
    fs.unlinkSync(manifestPath);
  }
  console.log(modified.length ? "\nDone. " + modified.length + " file(s) you edited were kept." : "\nDone.");
}

if (command === "uninstall") uninstall();
else install();
