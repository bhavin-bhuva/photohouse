# 1. Sign-in ignores email letter case

- Branch: `fix/signin-email-case`
- Builder: Antigravity · Final review and merge: Claude
- Source: audit "small" list (2026-12-16), item "sign-in email case"

## Goal
A photographer can sign in whatever letter case or surrounding spaces they type in the email field.
Today `Bhavin@Gmail.com ` cannot sign in to the account `bhavin@gmail.com`.

## Context
- Sign-up already stores emails trimmed and lowercased: `src/app/(auth)/register/actions.ts:15`
  (`.trim().toLowerCase()`), and the seed uses lowercase emails. So every stored email is lowercase.
- Sign-in looks the email up exactly as typed: `src/lib/auth.ts:25` (`where: { email: credentials.email }`,
  inside `authorize` of the NextAuth `CredentialsProvider`). `User.email` is `@unique` (`prisma/schema.prisma:95`),
  and a `findUnique` on it is case-sensitive in Postgres.
- So the fix is to normalise the typed email the same way sign-up does, before the lookup.

## Files
- `src/lib/auth.ts` - normalise the email in `authorize` before `findUnique`.

## Steps
1. In `authorize`, use `credentials.email.trim().toLowerCase()` for the lookup (one variable, used in the `where`).
2. Keep `findUnique` (do not switch to a case-insensitive `findFirst`: stored emails are already lowercase and the
   unique index stays in use).
3. Nothing else changes: the returned user object, the suspended check and the password check stay as they are.

## Do not touch
- Any other file. No schema change, no migration, no data update.
- Sign-up, the admin search, NextAuth callbacks (`jwt`, `session`), `src/lib/account-status.ts`, `src/proxy.ts`.
- Payments, production data, `.env*`, secrets.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 problems · build log has `Route (app)`
- `git diff --stat main` shows only `src/lib/auth.ts` (plus this brief and your review file).

## Done when
- The lookup in `authorize` uses the trimmed, lowercased email.
- The checks above pass, `review-agy.md` is written, and the PR is open with the link on the issue.
