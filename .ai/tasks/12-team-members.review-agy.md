# Review — 12. Team members (PH-14)

- Reviewer: Antigravity (fresh `ponytail-review`)
- Branch: `feature/team-members` (reviewed commit `3b5acbb`, app code `a4af58a`)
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

## Verdict

Looks good. Ship.
Not checked: `prisma migrate diff` locally (requires `--shadow-database-url`; verified on isolated PostgreSQL by Builder in `a4af58a`). Live `npm run e2e` not re-run by reviewer (passed 22/22 on `3b5acbb` on the dev stack).
