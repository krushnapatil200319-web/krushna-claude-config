# Next.js Review Rules

## Server vs client

Check every change for correct use of Server Components, Client Components, Server
Actions and Route Handlers. Never expose server-only functionality — or the modules that
hold secrets — to client code.

## Environment variables

Never expose secrets through `NEXT_PUBLIC_*`. For each env var touched, decide whether
it must remain server-only.

## Authorization

Hiding UI is not security:

```ts
if (!isAdmin) {
  hideButton();
}
```

The server / database must enforce the rule independently.

## Data fetching and caching

Check caching, stale data, revalidation, cache invalidation, and authentication-dependent
caching. Be especially careful that user-specific or tenant-specific responses cannot be
cached and served to another user.

## Server Actions

Check authentication, authorization, input validation, duplicate execution, and error
handling. Never trust values supplied by the browser, including hidden form fields.

## Loading and error states

For UI changes check: loading, success, empty, error, retry, slow network, duplicate
submission.

## Forms

Check client validation, server validation, duplicate submission, disabled state, failed
submission, stale form state, malformed input.

## Async UI / race conditions

What happens when:

1. request A starts
2. request B starts
3. request B finishes first
4. request A finishes later

Can a stale response A overwrite newer data from B? Look for missing abort/ignore logic
in effects and search-as-you-type handlers.

## Navigation

Check unauthorized navigation, expired sessions, redirects, back button, refresh, deep
links.

## Performance

Look for unnecessary client components, unnecessary API calls, N+1 requests, large
payloads, unnecessary re-renders, duplicate fetching, expensive server operations.
