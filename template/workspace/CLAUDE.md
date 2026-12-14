# Project: <name>

<One or two lines: what the product is and how the repos fit together.>

| Repo | What it is | Stack | Run | Check |
|---|---|---|---|---|
| `<repo-a>` | <what it does> | <stack> | `<command>` | `<command>` |
| `<repo-b>` | <what it does> | <stack> | `<command>` | `<command>` |

## Session notes (private, never in git)

- At the start of a session, read `STATUS.md` in this folder. It says where the work stands.
- When the user says "update status", or a task ends, rewrite `STATUS.md`. Replace old text, never
  add to the end. Maximum 30 lines. Remove finished work, because git already has it.
- Longer notes, plans and handoffs go in `docs/` in this folder, one file per topic, with one line
  each in `docs/README.md`. Read that list first and open only the file you need.
- Never create Claude files, status files or private notes inside the repos. Never commit them.

## Before any work

- Main working branch: `<dev or main>`.
- Read the repo's own `CLAUDE.md` or `AGENTS.md` if it has one.
- The team's rules win over the user's global rules on code style and structure. The user's git
  rules and the security rules never change.

## Changes that touch more than one repo

- Before changing an API, a table or a shared type, search every repo that uses it.

## Branches and commits

- Branch name: `<pattern>`
- Commit subject: `<pattern>`
