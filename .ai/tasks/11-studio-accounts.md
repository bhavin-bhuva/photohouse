# 11. Studio accounts: the studio owns events

- Branch: `feature/studio-accounts`
- Builder: Codex · Final review and merge: Claude
- Source: PH-13, card 4 of 5 from PH-10 (Bhavin's decisions, 2026-12-18). `/security-review` is required at final review.

## Goal
Every account belongs to exactly one studio (as Owner), every event belongs to a studio, and every "may this login use
this event" check in the dashboard goes through one shared helper that asks "is this login a member of the event's
studio?". Users see no change. PH-14 (team members) then only has to add Member rows.

## Needs approval
Moving this card to In Progress approves:
- **No existing data is deleted or changed in meaning.** The migration adds two tables and one column, then fills them:
  one new `Studio` row and one `StudioMember` row (role `OWNER`) for every existing `User` (photographers and admins),
  and sets the new `Event.studioId` on every existing event to its owner's studio. No existing column is changed or
  dropped; `Event.userId`, storage numbers, plans and file paths stay exactly as they are.
- Database (`prisma/schema.prisma`, new `prisma/migrations/20261221000000_studio_accounts/migration.sql`):
  new enum `StudioRole` (`OWNER`, `MEMBER`), new table `Studio`, new table `StudioMember` (unique `userId` = one studio
  per person), new required column `Event.studioId` (foreign key to `Studio`, `ON DELETE RESTRICT`, indexed).
- No payment code. `src/app/api/stripe/`, `src/lib/stripe.ts`, `src/lib/billing.ts`, the billing pages and the billing
  crons are not touched (see "Do not touch").

## Context
- **Design**: the studio owns events through `Event.studioId`. `Event.userId` stays and keeps meaning "the account that
  pays for this event" (= the studio owner). That keeps storage, limits, plan and billing working untouched:
  `checkStorageLimit` (`src/lib/storage.ts:57`, counts `event: { userId }` at :69), the daily snapshot
  (`src/app/api/cron/snapshot-storage/route.ts:18`), `bill-storage`, admin pages and S3 keys
  (`photographers/{userId}/...`, `src/lib/s3.ts:54`, `:95`, `src/lib/multipart.ts:82`) all key on `Event.userId`.
  In this card owner = the only member, so plan, storage, branding and limits are the studio's through its owner.
- **Access today** is an inline `userId: session.user.id` (or `event: { userId: session.user.id }`, or a later
  `event.userId !== session.user.id` compare) in each query. Find them all with:
  `grep -rnE "userId: ?session\.user\.id|event: \{ userId|\.userId !== session" src --include=*.ts --include=*.tsx`
  (about 100 lines in 24 files, list in "Files"). The ones on `Event`, or through `event:` on `Photo`, `SharedLink`,
  `FaceCluster`, `PhotoGroup`, `BurstCluster`, `PhotoSelection`, are access checks and change. The ones on user-level
  models (`User`, `Subscription`, `StudioProfile`, e.g. `src/app/dashboard/events/[id]/page.tsx:93`, `:107`,
  `settings/page.tsx:89`, `:93`, `actions.ts:834`, `profile/actions.ts`) read the owner's plan or branding and stay.
- **Pre-existing hole**: `getPresignedUploadUrl` and `getPresignedCoverUploadUrl` (`src/lib/s3.ts:32`, `:75`) never
  check that `eventId` belongs to the login. The photo row is checked later (`savePhotoRecord`,
  `src/app/dashboard/events/[id]/actions.ts:61`), but anyone logged in can put objects under another event's prefix.
  Add the event check there (step 4).
- Accounts are created only in `src/app/(auth)/register/actions.ts:37` and the seeds (`prisma/seed.ts:11`, `:34`,
  `scripts/seed-docs-data.ts:75`, `:322`). Events are created only in `src/app/dashboard/actions.ts:45` and
  `scripts/seed-docs-data.ts:162`, `:257`, `:295`. All must set the studio.
- Admin pages (`src/app/admin/**`) see every event on purpose and are guarded by `requireSuperAdmin()`: unchanged.
  Customer share pages and download routes (`share/[slug]`, `api/download/[slug]`, `api/download/photo`) use the share
  cookie, not a login: unchanged.
- No unit test runner. The isolation test is a new step in the existing e2e script (`scripts/e2e/share-flow.ts`).

## Files
- `prisma/schema.prisma` - `StudioRole`, `Studio`, `StudioMember`, `Event.studioId` + relations
- `prisma/migrations/20261221000000_studio_accounts/migration.sql` (new)
- `src/lib/studio-access.ts` (new) - the shared check
- Access checks switched to the helper (from the grep above):
  `src/lib/s3.ts`, `src/lib/multipart.ts`,
  `src/app/dashboard/page.tsx`, `src/app/dashboard/actions.ts`,
  `src/app/dashboard/events/[id]/page.tsx`, `actions.ts`, `qrCardActions.ts`,
  `src/app/dashboard/events/[id]/settings/page.tsx`, `settings/actions.ts`,
  `src/app/dashboard/events/[id]/selections/page.tsx`, `selections/actions.ts`,
  `src/app/dashboard/events/[id]/groups/actions.ts`, `culling/actions.ts`, `faces/actions.ts`,
  `src/app/dashboard/events/[id]/shared-links/customise/actions.ts`,
  `src/app/share/[slug]/preview/page.tsx`, `src/app/api/preview/[linkId]/route.ts`,
  `src/app/api/download/selection/[selectionId]/route.ts`
- `src/app/(auth)/register/actions.ts` - create the studio with the account
- `prisma/seed.ts`, `scripts/seed-docs-data.ts` - same for seed accounts and events (dev only)
- `scripts/e2e/share-flow.ts`, `scripts/e2e/README.md` - two-studio check
- `CLAUDE.md` - three lines under "Key architectural decisions" (step 8)

## Steps
1. **Schema** (`prisma/schema.prisma`):
   ```prisma
   enum StudioRole { OWNER MEMBER }
   model Studio {
     id        String         @id @default(cuid())
     createdAt DateTime       @default(now())
     members   StudioMember[]
     events    Event[]
   }
   model StudioMember {
     id        String     @id @default(cuid())
     studioId  String
     userId    String     @unique            // one studio per person (Bhavin, 2026-12-18)
     role      StudioRole
     createdAt DateTime   @default(now())
     studio    Studio     @relation(fields: [studioId], references: [id], onDelete: Cascade)
     user      User       @relation(fields: [userId], references: [id], onDelete: Cascade)
   }
   ```
   `User.studioMember StudioMember?`; `Event.studioId String`, `Event.studio Studio @relation(fields: [studioId],
   references: [id], onDelete: Restrict)`, `@@index([studioId])`. No studio name: branding stays on `StudioProfile`.
2. **Migration** (hand-written, one file, `npx prisma migrate dev --create-only` then edit): create enum and tables as
   Prisma generates them, then backfill with ids derived from the user id, so it needs no extension and a re-check is
   one query:
   ```sql
   INSERT INTO "Studio" ("id") SELECT 'st_' || "id" FROM "User";
   INSERT INTO "StudioMember" ("id", "studioId", "userId", "role")
     SELECT 'sm_' || "id", 'st_' || "id", "id", 'OWNER' FROM "User";
   ALTER TABLE "Event" ADD COLUMN "studioId" TEXT;
   UPDATE "Event" SET "studioId" = 'st_' || "userId";
   ALTER TABLE "Event" ALTER COLUMN "studioId" SET NOT NULL;
   -- then the foreign key (ON DELETE RESTRICT ON UPDATE CASCADE) and the index, as Prisma names them
   ```
   `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma` must then
   print no difference.
3. **Helper** `src/lib/studio-access.ts` (plain server module, not `"use server"`):
   ```ts
   /** The one check for "may this login use this event". Spread into an Event where, or nest as `event: eventAccess(id)`. */
   export function eventAccess(userId: string): Prisma.EventWhereInput {
     return { studio: { members: { some: { userId } } } };
   }
   /** The login's studio; null only for an account created outside register/seed. */
   export async function studioIdFor(userId: string): Promise<string | null> { /* StudioMember by userId */ }
   ```
   Membership is read in the same query as the event, so removing a member (PH-14) takes effect on the next request.
4. **Replace every access check** from the grep with the helper, keeping each query's shape, select and error:
   - `where: { id: eventId, userId: session.user.id }` -> `where: { id: eventId, ...eventAccess(session.user.id) }`
   - `event: { userId: session.user.id }` -> `event: eventAccess(session.user.id)` (also inside `id: { in: ... }`
     batch queries, `groups/actions.ts:186`, `actions.ts:198`)
   - fetch-then-compare (`events/[id]/page.tsx:112`, `settings/page.tsx:125`, `selections/page.tsx:24`,
     `selections/actions.ts:22`, `culling/actions.ts:121`, `api/download/selection/[selectionId]/route.ts:72`): put
     `eventAccess` in the `where` and drop the compare; keep the same 404 / 403 / "Forbidden" result.
   - helpers that take a `userId` (`qrCardActions.ts:16`, `shared-links/customise/actions.ts:15`,
     `culling/actions.ts:12`): keep the parameter, use `eventAccess(userId)` inside.
   - `src/app/dashboard/page.tsx:43`: list events with `db.event.findMany({ where: eventAccess(session.user.id), ... })`
     (same include and order); keep the user/subscription read for plan and limits.
   - `src/lib/s3.ts` `getPresignedUploadUrl` and `getPresignedCoverUploadUrl`: first
     `db.event.findFirst({ where: { id: eventId, ...eventAccess(session.user.id) }, select: { id: true } })`, return
     `{ error: "Event not found." }` if null, before the storage check. Leave the logo presign (user-level) alone.
   - Leave user-level lookups (`Subscription`, `StudioProfile`, `User` by `session.user.id`) and all `userId` S3 key
     paths as they are.
5. **New accounts and events**:
   - `register/actions.ts:37`: add `studioMember: { create: { role: "OWNER", studio: { create: {} } } }` to the same
     `user.create` (one write, no half-made account).
   - `dashboard/actions.ts:45`: `const studioId = await studioIdFor(session.user.id)`; if null return
     `{ error: "Your account has no studio. Contact support." }`; create the event with `studioId` and the same `userId`.
   - Seeds: upsert the studio and owner membership for each seeded user (`create` only, `update: {}`), set
     `studioId` on the seeded events.
6. **Nothing left behind**: the grep in Context must return only user-level lookups (`Subscription`, `StudioProfile`,
   `User`), storage-counter updates on `User`, and S3 key paths. Write the remaining lines into the PR description,
   each with one word why it stays.
7. **Two-studio e2e** (`scripts/e2e/share-flow.ts`): optional `E2E_OTHER_EMAIL` / `E2E_OTHER_PASSWORD` (a second
   photographer, so a second studio). When set, after the share link is made and before cleanup, sign that account in
   a fresh browser context and check, by the ids the first part created:
   `/dashboard/events/<id>`, `/dashboard/events/<id>/settings`, `/dashboard/events/<id>/selections` -> 404 page;
   `/api/preview/<linkId>` -> does not set a share cookie or reach the gallery; its own `/dashboard` does not list the
   event. Unset -> print "two-studio check skipped". Document both variables in `scripts/e2e/README.md`.
8. `CLAUDE.md`, "Key architectural decisions": **Studios** - every account has one studio (`StudioMember`, role
   `OWNER`); events belong to a studio (`Event.studioId`); `Event.userId` is the owner who pays (storage, plan,
   S3 paths). Every dashboard event check uses `eventAccess()` from `src/lib/studio-access.ts`; never compare
   `event.userId` with the session.

## Do not touch
- Payments and billing: `src/app/api/stripe/`, `src/lib/stripe.ts`, `src/lib/billing.ts`, `src/app/dashboard/billing/`,
  `src/app/pricing/`, `src/app/api/cron/snapshot-storage/`, `src/app/api/cron/bill-storage/`.
- `src/lib/storage.ts`, `User.storageUsedBytes` updates, `src/lib/photo-cleanup.ts`: storage stays per owner account.
- S3 key formats and existing objects (files keep their paths). `src/app/admin/**`. Customer share/download auth.
- No studio UI, no rename, no invites, no role checks beyond membership (PH-14 and later).
- Production data, `.env*`, secrets. The migration reaches production only through `ops/bin/photohouse-release`.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- `npx prisma migrate diff ...` (step 2) prints no difference.
- On a dev database with existing users and events, after `migrate deploy`:
  `SELECT count(*) FROM "User" u LEFT JOIN "StudioMember" m ON m."userId" = u.id WHERE m.id IS NULL;` -> 0, and
  `SELECT count(*) FROM "Event" e JOIN "StudioMember" m ON m."studioId" = e."studioId" AND m."userId" = e."userId" AND m.role = 'OWNER';`
  equals `SELECT count(*) FROM "Event";`.
- Grep from step 6, result pasted into the PR.
- `npm run e2e` with `E2E_OTHER_EMAIL`/`E2E_OTHER_PASSWORD` set: all checks pass, including the two-studio ones.
  Register the second account once on the dev stack at `/register`.
- Register a new account: it can create an event and upload a photo.

## Done when
- Every account and every event has a studio; existing users see their events, photos, links and storage as before.
- A second studio's login gets 404/403 on every page, action and route of the first studio's event (e2e proves the
  pages and preview; the grep shows the actions use the same helper).
- No dashboard check compares `event.userId` with the session any more.
