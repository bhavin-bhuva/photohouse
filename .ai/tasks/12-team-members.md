# 12. Team members: invite people to a studio

- Branch: `feature/team-members`
- Builder: Codex · Final review and merge: Claude
- Source: PH-14, card 5 of 5 from PH-10 (Bhavin's decisions, 2026-12-18). `/security-review` is required at final review.

## Goal
A studio owner can invite people by link. They join with their own login, work on the studio's events and photos, and
lose access the moment the owner removes them. Only the owner sees billing and the Team page. Everything a member
uploads is counted, billed and stored under the owner, the same as the owner's own uploads.

## Needs approval
Moving this card to In Progress approves:
- **Existing data is not changed or deleted by the migration.** It only adds one empty table.
- **"Remove member" deletes that member's login** (their `User` row, which cascades only their `StudioMember` row,
  plus a `StudioProfile` if they have one). It never deletes events, photos or links: those belong to the studio and
  the owner (`Event.userId` = owner, enforced by step 3). A removed person can be invited again with the same email.
- Database (`prisma/schema.prisma`, new `prisma/migrations/20261222000000_studio_invites/migration.sql`):
  new table `StudioInvite` (`id`, `studioId` FK to `Studio` `ON DELETE CASCADE`, `email`, `tokenHash` unique,
  `expiresAt`, `createdAt`, unique `(studioId, email)`), and the `Studio.invites` relation. No existing column changes.
- No payment code. `src/app/api/stripe/`, `src/lib/stripe.ts`, `src/lib/billing.ts`, `src/app/dashboard/billing/**`
  and `src/app/pricing/**` are not edited. Members are kept out of `/dashboard/billing` by `src/proxy.ts` (step 5).

## Context
- **After PH-13** (`.ai/tasks/11-studio-accounts.md`): every account has one `StudioMember` (`userId` unique), events
  belong to a studio (`Event.studioId`), and every dashboard event check is `eventAccess(session.user.id)`
  (`src/lib/studio-access.ts:5`). Membership is read inside each event query, so a member already sees the studio's
  events once their `StudioMember` row exists. Nothing in the access checks needs to change.
- **What does need to change: "who pays".** `Event.userId` means "the owner who pays" (storage, plan, S3 paths,
  storage counter, row lock). Today the code uses `session.user.id` for that, which is only right while the login is
  the owner. For a member these lines must use the studio owner's id instead:
  - `src/lib/s3.ts:52`, `:62`, `:100`, `:109` (storage check, photo and cover key paths), `:161` (logo, see step 6)
  - `src/lib/multipart.ts:66` (`userId`, used at `:78` storage check and `:82` key), `:126` (key prefix check),
    `:219`, `:221`, `:225`, `:249` (row lock, limit read, storage total, counter update)
  - `src/app/dashboard/page.tsx:46` (user + subscription: plan, event limit, overrides), `:82` (storage bar)
  - `src/app/dashboard/actions.ts:29` (event limit), `:46` (studio), `:55` (`Event.userId` of a new event)
  - `src/app/dashboard/events/[id]/page.tsx:94` (plan), `:108` (branding)
  - `src/app/dashboard/events/[id]/actions.ts:48` (storage status), `:105` (counter), `:180`, `:226`
    (`deletePhotoRowsCounted` lock + counter), `:253` (cover prefix), `:835` (culling plan)
  - `src/app/dashboard/events/[id]/settings/page.tsx:90` (branding/watermark), `:94` (plan)
  - `src/app/dashboard/events/[id]/settings/actions.ts:385` (event delete: lock + counter)
  For the owner, owner id = `session.user.id`, so owners see no change.
- Already correct, leave: `qrCardActions.ts` reads branding via `link.event.user.studioProfile`; `savePhotoRecord`'s
  culling check uses `event.user.subscription`; customer share/download routes read the event's owner.
- **Access ends at once**: `src/proxy.ts:15` and the `jwt` callback (`src/lib/auth.ts:72`) call
  `activeAccount()` (`src/lib/account-status.ts:10`) on every request; a deleted user gets `null`, the proxy sends them
  to force-signout and `getServerSession` returns null in actions. So deleting the member's `User` is enough.
- **Deleting a member is safe**: `User` relations are `Event` (Cascade, but members own none once step 3 is done),
  `Subscription` (members get none), `StudioProfile`, `StorageSnapshot`, `UsageInvoice` (owners only, from the
  billing crons which loop over `Subscription`), `StudioMember` (Cascade), `AdminActivityLog` (Restrict, admins only:
  the delete is limited to role `PHOTOGRAPHER`). `Photo` has no uploader column, so work stays with the studio.
- Account creation pattern to copy: `src/app/(auth)/register/actions.ts` (bcrypt 12, lowercase email, 8-char minimum).
  Login shows `t.auth.login.registeredBanner` for `?registered=true` (`src/app/(auth)/login/LoginClientPage.tsx:23`).
- Billing actions are already harmless for a member: with no `Subscription` row both
  `createPortalSessionAction` and `startPaygCheckoutAction` redirect to `/pricing`
  (`src/app/dashboard/billing/actions.ts:19`, `:36`). That is why billing files need no edit.
- i18n: every new string goes into `en.ts`, `ja.ts`, `gu.ts` (`src/lib/i18n/locales/`), or tsc fails.
- "Studio deletion" from the issue: no such action exists outside `src/app/admin/**`, so there is nothing to hide.

## Files
- `prisma/schema.prisma` - `StudioInvite` model, `Studio.invites`
- `prisma/migrations/20261222000000_studio_invites/migration.sql` (new, generated)
- `src/lib/studio-access.ts` - `studioSeat()` (step 2)
- Payer lines from Context: `src/lib/s3.ts`, `src/lib/multipart.ts`, `src/app/dashboard/page.tsx`,
  `src/app/dashboard/actions.ts`, `src/app/dashboard/events/[id]/page.tsx`, `src/app/dashboard/events/[id]/actions.ts`,
  `src/app/dashboard/events/[id]/settings/page.tsx`, `src/app/dashboard/events/[id]/settings/actions.ts`
- `src/proxy.ts` - owner-only paths
- `src/app/dashboard/team/page.tsx`, `TeamClient.tsx`, `actions.ts` (new) - Team page
- `src/app/(auth)/join/[token]/page.tsx`, `JoinClientPage.tsx`, `actions.ts` (new) - join by link
- `src/app/dashboard/UserMenu.tsx`, `src/components/MobileNav.tsx`, `src/app/dashboard/layout.tsx`,
  `src/app/dashboard/page.tsx` - Team link for owners, billing link hidden for members
- `src/app/dashboard/profile/page.tsx`, `src/app/dashboard/profile/actions.ts` - branding owner-only
- `src/lib/i18n/locales/en.ts`, `ja.ts`, `gu.ts` - `team` and `join` strings
- `scripts/e2e/share-flow.ts`, `scripts/e2e/README.md` - team check
- `CLAUDE.md` - extend the **Studios** paragraph (step 10)

## Steps
1. **Schema + migration**:
   ```prisma
   model StudioInvite {
     id        String   @id @default(cuid())
     studioId  String
     email     String                      // lowercased
     tokenHash String   @unique            // sha256 hex of the link token; the token itself is never stored
     expiresAt DateTime
     createdAt DateTime @default(now())
     studio    Studio   @relation(fields: [studioId], references: [id], onDelete: Cascade)
     @@unique([studioId, email])
   }
   ```
   `Studio.invites StudioInvite[]`. `npx prisma migrate dev --create-only --name studio_invites`, rename the folder to
   `20261222000000_studio_invites`, no hand edits. `npx prisma migrate diff --from-migrations prisma/migrations
   --to-schema-datamodel prisma/schema.prisma` prints no difference.
2. **Helper** in `src/lib/studio-access.ts`, next to `eventAccess`:
   ```ts
   /** The login's studio, its role there, and the owner who pays. null = no studio (or an ownerless one). */
   export async function studioSeat(userId: string): Promise<{ studioId: string; role: StudioRole; ownerId: string } | null>
   ```
   One query: `studioMember.findUnique({ where: { userId }, select: { studioId, role, studio: { select: { members:
   { where: { role: "OWNER" }, select: { userId: true }, take: 1 } } } } })`. Keep `studioIdFor` (or replace its one
   caller and delete it). Do not cache: role and membership must be read fresh.
3. **Payer lines** (every line in Context): `const seat = await studioSeat(session.user.id); if (!seat) return <the
   function's existing not-found/unauthorized result>;` then use `seat.ownerId` where it used `session.user.id` as the
   payer. Keep `eventAccess(session.user.id)` for the access part (the login, not the owner). In `multipart.ts` split
   the single `userId` at `:66` into the login (for `eventAccess`) and `ownerId` (for storage, key, prefix, lock,
   counter). In `dashboard/actions.ts` use `seat.studioId` and `userId: seat.ownerId` for the new event, and count the
   event limit on the owner. Afterwards
   `grep -rnE "session\.user\.id" src/lib/s3.ts src/lib/multipart.ts src/app/dashboard --include=*.ts --include=*.tsx`
   may show only: `eventAccess(...)`, `studioSeat(...)`, personal-profile reads/updates on `User` (name, password),
   `qrCardActions`/`customise` helper calls that pass it into `eventAccess`, and the billing files. Paste the result in
   the PR.
4. **Team page** `src/app/dashboard/team/` (owner only; page and every action check `seat?.role === "OWNER"` themselves,
   not only the proxy):
   - `page.tsx` (server): `redirect("/dashboard?error=access_denied")` for non-owners. Lists members of
     `seat.studioId` (name, email, role, joined date; owner first) and invites with `expiresAt > now` (email, expiry).
   - `actions.ts` (`"use server"`):
     - `createInviteAction(email)`: trim + lowercase; reject empty, over 254 chars, or without one `@`; reject if a
       `User` with that email exists ("This person already has a PhotoHouse account."). Delete this studio's expired
       invites, then `upsert` on `(studioId, email)` with a new `tokenHash` and `expiresAt = now + 7 days` (re-inviting
       replaces the old link). Token: `randomBytes(32).toString("base64url")`; hash: `createHash("sha256")` hex
       (`node:crypto`). Return `{ link: \`${process.env.NEXTAUTH_URL}/join/${token}\` }` once; it cannot be shown again.
     - `cancelInviteAction(inviteId)`: `deleteMany({ where: { id, studioId: seat.studioId } })`.
     - `removeMemberAction(userId)`: `db.user.deleteMany({ where: { id: userId, role: "PHOTOGRAPHER", studioMember:
       { studioId: seat.studioId, role: "MEMBER" } } })`; count 0 -> `{ error }`. This can never hit the owner, an admin,
       or another studio. `revalidatePath("/dashboard/team")` in all three.
   - `TeamClient.tsx`: invite form (email) -> shows the link with a Copy button (`navigator.clipboard`) and the note
     "Send this link yourself. It works once and expires in 7 days."; Cancel per invite; Remove per member with a confirm
     modal (`createPortal`, as other modals). Follow the profile page's layout and components.
5. **Owner-only routes** in `src/proxy.ts`: after the account check, for paths starting with `/dashboard/billing` or
   `/dashboard/team`, `const seat = await studioSeat(id)`; if `seat?.role !== "OWNER"` redirect to
   `/dashboard?error=access_denied` (the existing toast). Only those two prefixes get the extra query.
6. **Branding owner-only**: profile page passes `isOwner` and renders `StudioBrandingForm` / `WatermarkSettings` only
   for owners (personal info and password stay for everyone). The three branding actions in
   `src/app/dashboard/profile/actions.ts` (`:48`, `:74`, `:91` upserts) and `getPresignedLogoUploadUrl` (`s3.ts:145`, key at `:161`)
   return `{ error: "Only the studio owner can change branding." }` for members.
7. **Nav**: `dashboard/layout.tsx` reads `studioSeat` once and passes `isOwner` to `MobileNav`; `dashboard/page.tsx`
   passes it to `UserMenu` and hides its own billing link (`:192`) for members. Owners get a "Team" link
   (`/dashboard/team`) in both menus; members do not see Billing or Team.
8. **Join** `src/app/(auth)/join/[token]/`:
   - `page.tsx` (server): hash the token, find the invite with `expiresAt > now`. None -> "This invite link is invalid or
     has expired. Ask the studio owner for a new one." Otherwise show the studio name (owner's
     `StudioProfile.studioName`, or none), the invited email (read-only), and the form.
   - `actions.ts` `joinStudioAction(token, formData)`: name required, password at least 8 (same as register).
     **Works while public signups are off** (the owner's invite is the consent; Bhavin may override, see comment). In one
     `db.$transaction`: re-read the invite by hash with `expiresAt > now`; `deleteMany({ where: { id } })` and require
     count 1 (single use under races); create the `User` (`email: invite.email`, `name`, bcrypt-12 `passwordHash`,
     role default) with `studioMember: { create: { studioId: invite.studioId, role: "MEMBER" } }` and **no
     Subscription**. Unique-email violation (P2002) -> "This person already has a PhotoHouse account." Then
     `redirect("/login?registered=true")`.
   - The proxy matcher does not include `/join`, so it is public; leave it that way.
9. **E2E** in `scripts/e2e/share-flow.ts`, after the two-studio block, before cleanup: owner opens `/dashboard/team`,
   invites `e2e-member-<timestamp>@example.test`, reads the link; a fresh context opens it, joins, signs in, and checks
   the owner's event page opens (200, event name visible). Owner removes the member; the member's next
   `goto(eventUrl)` lands on `/login`. Also check `/dashboard/billing` and `/dashboard/team` redirect the member to
   `/dashboard?error=access_denied` before removal, and that the used link shows the invalid message. Document in
   `scripts/e2e/README.md`. The removal also cleans up the test account.
10. `CLAUDE.md`, **Studios**: owners invite members from `/dashboard/team` (hashed single-use links, 7 days, `/join`);
    members use the studio's events; anything that pays (storage, plan, S3 path, counters) uses
    `studioSeat(...).ownerId`, never `session.user.id`; billing and team are owner-only (`src/proxy.ts` + the page).

## Do not touch
- Payments and billing: `src/app/api/stripe/`, `src/lib/stripe.ts`, `src/lib/billing.ts`, `src/app/dashboard/billing/**`,
  `src/app/pricing/**`, `src/app/api/cron/snapshot-storage/`, `src/app/api/cron/bill-storage/`.
- `src/lib/storage.ts`, `src/lib/photo-cleanup.ts` (callers pass the owner id; the functions stay), S3 key formats,
  existing objects. `eventAccess()` and the access checks from PH-13. `src/app/admin/**`. Share/download auth.
- `src/app/(auth)/register/**`: public signup is unchanged.
- No email sending, no roles beyond Owner/Member, no transfer of ownership, no member leaving by themselves.
- Production data, `.env*`, secrets. The migration reaches production only through `ops/bin/photohouse-release`.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- `npx prisma migrate diff ...` (step 1) prints no difference.
- Grep from step 3, result pasted into the PR.
- `npm run e2e` (with `E2E_OTHER_EMAIL`/`E2E_OTHER_PASSWORD` set): all checks pass, including the team ones.
- By hand on dev: as a member, upload a photo to the owner's event, then
  `SELECT "storageUsedBytes" FROM "User"` for owner and member: only the owner's grew, and the new `Photo.s3Key`
  starts with `photographers/<ownerId>/`. A member creates an event: its `userId` is the owner's.
- `SELECT "tokenHash" FROM "StudioInvite"` never equals the token in the link.

## Done when
- The owner can invite by link, cancel an invite, and remove a member from `/dashboard/team`; members cannot open it.
- A link works once, expires after 7 days, is stored only as a hash, and is refused for an email that already has an
  account.
- A member works on the studio's events and photos; storage, plan, limits and file paths are the owner's.
- A removed member is signed out on their next request; the studio's events and photos are unchanged.
- Members do not see Billing, Team or the studio branding settings.
