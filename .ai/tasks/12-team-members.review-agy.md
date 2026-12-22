# Review — 12. Team members (PH-14)

- Reviewer: Antigravity (fresh `ponytail-review`)
- Branch: `feature/team-members` (initial review `3b5acbb` / app code `a4af58a`; re-review `708b539`)
- Brief: `.ai/tasks/12-team-members.md`

## What this change does

Adds `StudioInvite` (one table, `tokenHash` unique, `(studioId, email)` unique, `ON DELETE CASCADE` on `Studio`) and replaces `studioIdFor` with `studioSeat(userId)` in `src/lib/studio-access.ts`, returning `{ studioId, role, ownerId }` (or `null` for no studio / ownerless studio). Switches all payer lookups (storage checks/counters, S3 key prefixes, multipart row lock/aggregate, plan limits, event creation `userId`, branding reads, culling plan) to `seat.ownerId`, while keeping `eventAccess(session.user.id)` for authorization. Adds owner-only `/dashboard/team` (create/cancel hashed single-use 7-day invite links, remove member by deleting their `User` row), public `/join/[token]` (creates `MEMBER` login with no subscription, works when public signups are off, transaction-safe single use), owner-only route guards in `src/proxy.ts` for `/dashboard/billing` and `/dashboard/team`, owner-only branding checks on `/dashboard/profile` and `getPresignedLogoUploadUrl`, updated nav menus, i18n keys (`en`/`gu`/`ja`), `CLAUDE.md`, and team E2E checks in `scripts/e2e/share-flow.ts`.

## Findings

No must-fix or should-fix findings.

### Nice to have

1. **Owner name in `UserMenu` can go stale after renaming in Profile** (`src/app/dashboard/page.tsx:150`)
   - **What this is:** `UserMenu` now receives `session.user.name` instead of `user.name` so a member does not see the owner's name and email.
   - **Problem:** `src/lib/auth.ts` does not refresh `token.name` in the `jwt` callback, so after renaming themselves on `/dashboard/profile`, a user sees their old name in `UserMenu` on `/dashboard` until signing out and back in.
   - **Fix:** Fetch the current login's `name` separately (or leave as-is since it only affects display after rename).
   - **If we skip it:** Minor display staleness until next sign-in; zero access or data impact.

## Checks run

- `npx prisma generate`: passed (7.4.2).
- `npx tsc --noEmit`: passed (exit 0).
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below the `main` baseline of 51 (19 errors, 32 warnings).
- `npm run build`: passed (exit 0), printed `Route (app)` with both `├ ƒ /dashboard/team` and `├ ƒ /join/[token]`.
- `grep -rn "studioIdFor" src/ scripts/`: 0 remaining references.
- `grep -rnE "session\.user\.id" src/lib/s3.ts src/lib/multipart.ts src/app/dashboard --include='*.ts' --include='*.tsx'`: every hit is `eventAccess(...)`, `studioSeat(...)`, personal-profile reads/updates (`profile/page.tsx`, `profile/actions.ts`, `dashboard/actions.ts:69`), `qrCardActions`/`customise` helpers passing it into `eventAccess`, or untouched billing files.
- Broad payer grep (`userId|studioProfile|subscription|storageUsedBytes|storageLimit|checkStorageLimit|deletePhotoRowsCounted` across `src/app/dashboard/`, `src/lib/s3.ts`, `src/lib/multipart.ts`): confirmed no missed `session.user.id` payer lines.
- Do-not-touch check (`git diff --name-only origin/main...HEAD`): no files touched in `src/app/api/stripe/`, `src/lib/stripe.ts`, `src/lib/billing.ts`, `src/app/dashboard/billing/**`, `src/app/pricing/**`, `src/app/api/cron/**`, `src/lib/storage.ts`, `src/lib/photo-cleanup.ts`, `src/app/admin/**`, `src/app/(auth)/register/**`, or share/download auth.
- Migration SQL review: `prisma/migrations/20261222000000_studio_invites/migration.sql` matches `prisma/schema.prisma` exactly; adds only one empty table with unique indexes and cascading FK to `Studio`. No existing data modified.
- Dev-stack E2E (run by Claude for Bhavin on `3b5acbb`, comment `01a29d16-803d-7908-9053-c90984c1125e`): 22/22 passed, including invite → join → used link refused, member event access, member denied billing/team, removed member signed out to `/login`, retained event/photo, second-studio isolation, and manual check confirming member-created event and upload use owner `userId`/`studioId`, `photographers/<ownerId>/` key prefix, and owner `storageUsedBytes`.

## Notes for final review

- **`/security-review` is required** at final review per the brief and PH-14 description.
- `joinStudioAction` pre-checks invite existence/expiry before `bcrypt.hash(password, 12)` and claims inside `$transaction` with `deleteMany({ where: { id: invite.id, tokenHash, expiresAt: { gt: new Date() } } })` requiring `count === 1`, preventing both CPU DoS on garbage tokens and concurrent/replaced-token races.
- `removeMemberAction` restricts deletion to `{ id: userId, role: "PHOTOGRAPHER", studioMember: { studioId, role: "MEMBER" } }`, so it cannot delete an owner, admin, or another studio's user.
- Pre-existing follow-ups noted in the plan (out of scope here): admin deletion of an owner leaves studio members ownerless; `deleteS3Object`/`deleteS3Objects` in `src/lib/s3.ts` lack session/key checks.
- Note for PR body: `payer.txt` grep output was attached by Builder on PH-14 and is included in the PR.

## Re-review (`55c5730..708b539`)

Reviewed the fix for Final reviewer's finding #1 (suspended studio owner leaving members signed in):

- **`src/lib/account-status.ts`**: `activeAccount()` now selects `studioMember.studio.members` (`where: { role: "OWNER" }, take: 1`) -> `user.isSuspended` in the same single query and returns `null` when that owner is suspended. Confirmed both callers (`src/proxy.ts:17` and `src/lib/auth.ts:74`) revoke access immediately; `user.studioMember` being `null` (e.g., `SUPER_ADMIN`) or an unsuspended owner continues to work.
- **`scripts/e2e/owner-suspension.test.ts`**: new isolated test verifies the proxy allows the member while the owner is active, redirects to `/api/auth/force-signout` once the owner is suspended, and `forceSignOut()` clears `next-auth.session-token` (`maxAge: 0`) and redirects to `/login`. Cleans up its mocks.
- Scope check: `git diff --stat 55c5730...708b539` touches only `src/lib/account-status.ts` and `scripts/e2e/owner-suspension.test.ts`.
- Minor note (not blocking): `CredentialsProvider.authorize` in `src/lib/auth.ts` is unchanged, so a member signing in fresh while their owner is suspended is bounced to `/login` on the very next request without a suspension reason message.

### Re-review checks run on `708b539`

- `npx tsx --test scripts/e2e/owner-suspension.test.ts`: passed (1/1).
- `npx tsc --noEmit`: passed (exit 0).
- `npm run lint`: 43 problems (19 errors, 24 warnings) — unchanged, below the `main` baseline of 51.
- `npm run build`: passed (exit 0), printed `Route (app)` with `├ ƒ /dashboard/team` and `├ ƒ /join/[token]`.
- `grep -rn "activeAccount" src/`: only `src/proxy.ts:17` and `src/lib/auth.ts:74`.

## Verdict

Looks good. Ship.
Not checked: live `npm run e2e` after `708b539` (dev browser 22/22 run was on `3b5acbb`; `708b539` verified with `scripts/e2e/owner-suspension.test.ts` and Builder's throwaway Postgres check). `prisma migrate diff` verified on throwaway Postgres 16 by Final reviewer on `55c5730`.
