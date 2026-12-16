# Review: 1. Sign-in ignores email letter case

## Summary of changes
- `src/lib/auth.ts`: In `CredentialsProvider.authorize`, normalized `credentials.email` with `.trim().toLowerCase()` into `email`, returned `null` early if `email` is empty (whitespace-only input), and passed `{ email }` to `db.user.findUnique`.

## Verification results
- `npx tsc --noEmit`: passed (0 errors, exit code 0).
- `npm run lint`: 51 problems (19 errors, 32 warnings) — matches the `main` baseline; 0 issues in `src/lib/auth.ts`.
- `npm run build`: passed (exit code 0, `/tmp/build.log` includes `Route (app)`).
- `git diff --stat main`: only `.ai/tasks/1-signin-email-case.md`, `.ai/tasks/1-signin-email-case.review-agy.md`, and `src/lib/auth.ts`.

## Ponytail review
**What this change does:**
In `src/lib/auth.ts`, `authorize` trims spaces and lowercases the email typed at sign-in before looking up the user with `db.user.findUnique`. If the email is only spaces, it returns `null` before querying the database. Everything else (password check, suspension check, login timestamp update, and JWT/session callbacks) stays identical.

**Looks good. Ship.**
Checked `src/lib/auth.ts` against `src/app/(auth)/register/actions.ts` (`.trim().toLowerCase()`), `prisma/seed.ts` (lowercase emails), `prisma/schema.prisma` (`User.email @unique`), `src/app/(auth)/login/LoginClientPage.tsx` (`signIn("credentials", ...)`), and all `db.user.*` calls in `src/`.

- **Not checked:** Live runtime sign-in against PostgreSQL (`npm run e2e` was not run because the brief did not ask for it and no unit test runner is configured).
