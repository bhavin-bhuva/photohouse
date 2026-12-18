# 8. Individual storage and event limits per user

- Branch: `feature/individual-limits`
- Builder: Codex · Final review and merge: Claude
- Source: PH-10, card 1 of 5 (Bhavin, 2026-12-18). The other cards are separate issues: two plans, pay-as-you-go
  billing, studio accounts, team members.

## Goal
The super admin can set a storage limit and an event limit for one user. That value stays until the admin clears it,
whatever happens to the plan or the common plan limits. Everyone else follows their plan. Event limits become
optional: 0 means unlimited, and that is the new default.

## Context
- `User.storageLimit` (`prisma/schema.prisma`, model User) is a **copy of the plan's limit**. It is rewritten by
  "save plan limits" (`src/app/admin/settings/actions.ts:93-107`), by both plan-change actions
  (`src/app/admin/photographers/actions.ts:29-32`, `src/app/admin/subscriptions/actions.ts:76-79`) and by the Stripe
  webhook. The existing "Limit" button (`src/app/admin/storage/actions.ts:80`) writes the same column, so a manual
  limit is lost at the next rewrite.
- Design: keep `storageLimit` and all those writers exactly as they are (it means "plan limit"). Add two nullable
  override columns and let every **reader** use `override ?? plan value`. So the Stripe webhook needs no edit.
- Storage readers: `src/lib/storage.ts:59-90` (`checkStorageLimit`: upload checks and dashboard),
  `src/lib/multipart.ts:218,232` (final check inside the locked transaction),
  `src/app/dashboard/billing/page.tsx:71-73`, `src/app/admin/storage/page.tsx:43,91-93,105,195`,
  `src/app/admin/photographers/[userId]/page.tsx:126,224`.
- Event limit readers, the same tier map three times: `src/app/dashboard/actions.ts:36-48`,
  `src/app/dashboard/page.tsx:77-83`, `src/app/dashboard/billing/page.tsx:75-80`.
- Plan descriptions that print `${eventLimits.X} events`: `src/app/admin/photographers/page.tsx:112`,
  `src/app/admin/photographers/[userId]/page.tsx:105`, `src/app/admin/subscriptions/page.tsx:241-242`.
- New accounts get the DB default of 1 GB, not the Free limit set by the admin (`src/app/(auth)/register/actions.ts`).
- Admin screens use plain English strings (no i18n there today).

## Files
- `prisma/schema.prisma`, `prisma/migrations/20261218090000_add_user_limit_overrides/migration.sql` (new)
- `src/lib/plans.ts` - two small pure helpers
- `src/lib/platform-settings.ts` - event limit defaults
- `src/lib/storage.ts`, `src/lib/multipart.ts` - effective storage limit
- `src/app/dashboard/actions.ts`, `src/app/dashboard/page.tsx`, `src/app/dashboard/billing/page.tsx`
- `src/app/dashboard/StorageBanner.tsx`, `src/app/dashboard/events/[id]/UploadModal.tsx`, `src/app/dashboard/events/[id]/actions.ts`
- `src/app/dashboard/CreateEventModal.tsx`, `src/lib/i18n/locales/en.ts`, `src/lib/i18n/locales/ja.ts`, `src/lib/i18n/locales/gu.ts`
- `src/app/admin/storage/actions.ts`, `page.tsx`, `StorageClient.tsx` - set and clear a user's limits
- `src/app/admin/settings/actions.ts`, `SettingsClient.tsx` - allow 0 events
- `src/app/admin/photographers/page.tsx`, `src/app/admin/photographers/[userId]/page.tsx`,
  `src/app/admin/subscriptions/page.tsx` - labels and effective limit
- `src/app/(auth)/register/actions.ts` - start with the admin's Free limit
- `CLAUDE.md` - "Plan gating" section

## Steps
1. Schema, model User, under `storageLimit`:
   ```prisma
   storageLimitOverride BigInt? // set by a super admin; null = plan limit (storageLimit)
   maxEventsOverride    Int?    // set by a super admin; null = plan limit, 0 = unlimited
   ```
2. Migration, exactly this SQL (tested by the planner on a scratch Postgres 16: applies after all current migrations,
   no drift against the schema, keeps only manual limits that are still in effect):
   ```sql
   -- AlterTable
   ALTER TABLE "User" ADD COLUMN "storageLimitOverride" BIGINT,
   ADD COLUMN "maxEventsOverride" INTEGER;

   -- Preserve only the latest manual limit when it differs from both plan sources.
   UPDATE "User" u
   SET "storageLimitOverride" = u."storageLimit",
       "storageLimit" = p."planLimit"
   FROM (
     SELECT x."id", x."settingLimit",
       COALESCE((SELECT sp."storageBytes" FROM "StripePlan" sp WHERE sp."isActive" AND sp."tier" = x."tier" LIMIT 1), x."settingLimit") AS "planLimit", x."tier"
     FROM (
       SELECT us."id", t."tier",
         COALESCE(
           (SELECT ps."value"::bigint FROM "PlatformSettings" ps WHERE ps."key" = 'plan_storage_' || lower(t."tier"::text) || '_bytes'),
           CASE t."tier" WHEN 'STUDIO' THEN 536870912000 WHEN 'PRO' THEN 53687091200 ELSE 1073741824 END) AS "settingLimit"
       FROM "User" us
       LEFT JOIN "Subscription" s ON s."userId" = us."id"
       CROSS JOIN LATERAL (SELECT COALESCE(s."planTier", 'FREE') AS "tier") t
     ) x
   ) p
   WHERE p."id" = u."id"
   AND (
     SELECT l."metadata"->>'newLimitBytes' FROM "AdminActivityLog" l
     WHERE l."action" = 'INCREASED_STORAGE_LIMIT' AND l."targetId" = u."id"
     ORDER BY l."createdAt" DESC LIMIT 1
   ) = u."storageLimit"::text
   AND u."storageLimit" <> p."settingLimit"
   AND NOT EXISTS (
     SELECT 1 FROM "StripePlan" sp
     WHERE sp."isActive" AND sp."tier" = p."tier" AND sp."storageBytes" = u."storageLimit"
   );
   ```
   Write the file by hand and run `npx prisma generate`. Do not run `migrate dev` against the dev or production DB.
3. `src/lib/plans.ts` (no DB import there, keep it so):
   - `resolveEventLimit(tier, planLimits: Record<"FREE" | "PRO", number>, override: number | null): number | null`:
     value = `override ?? (tier === "STUDIO" ? 0 : planLimits[tier])`; return `null` (unlimited) when it is 0.
   - `eventLimitLabel(n: number)`: `"Unlimited events"` for 0, else `` `${n} events` ``.
   Use the first in place of the three tier maps, the second in the plan descriptions.
4. `platform-settings.ts`: defaults `max_events_free` and `max_events_pro` become `"0"`; comment that 0 = unlimited.
5. Storage readers: also select `storageLimitOverride` and use `storageLimitOverride ?? storageLimit`.
   In `multipart.ts` keep the row lock and transaction as they are.
6. `createEventAction`: pass `user.maxEventsOverride`; the error becomes
   `` `Your account allows up to ${limit} events.` `` (the limit may no longer come from the plan).
7. Plan limits form: events accept a whole number >= 0, on both client and server (`Number.isInteger(v) && v >= 0` on
   the server, so NaN is refused); storage stays > 0. Input `min="0"`, and the heading says "0 = unlimited".
8. `admin/storage/actions.ts`: replace `increaseLimitAction` with
   `setUserLimitsAction(targetUserId, { storageBytes: string | null, maxEvents: number | null }, reason)`.
   Keep `requireSuperAdmin()` first, the transaction and the activity log (action `SET_USER_LIMITS`, metadata: both
   values and the reason). Validate: storage null or > 0; events null or a whole number from 0 to 1,000,000. Write only the two
   override columns.
9. `StorageClient.tsx`: turn the existing modal into "Set limits for this user". Two inputs filled with the current
   overrides: storage in GB and events. Empty = follow the plan; show the plan's storage limit as the hint, and
   "0 = unlimited" for events. Keep presets and reason. Remove the "must be greater than current" check: lowering and
   clearing are allowed. Add both overrides to `StorageRow` (`storageLimit` stays the plan value), compute the
   limit and % from the effective value, show a small "Custom" mark on rows with any override, and update both fields in
   `setRows` after saving.
10. `registerAction`: `storageLimit: (await getPlanStorageLimits()).FREE` on create.
11. `CLAUDE.md`, "Plan gating": describe the overrides, "effective limit = override ?? plan", and 0 = unlimited events.

## Do not touch
- `src/app/api/stripe/`, `src/lib/stripe.ts`, `src/app/pricing/`, `src/app/dashboard/billing/actions.ts`. In
  `billing/page.tsx` change only the limit lines named above.
- Plan names, tiers and feature gates (ZIP, watermark, themes, culling): the next card.
- `StripePlan.maxEvents` and the two sources of plan storage (StripePlan row vs settings): the next card.
- `recalculateStorageAction`, production data, `.env*`, the `photohouse-*` containers.

## Checks
- `npx prisma generate`, `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- `grep -rn "storageLimit" src --include=*.ts --include=*.tsx | grep -v generated`: every read for a limit uses the
  override; only the plan writers are left without it.
- Helper check with a throwaway `npx tsx -e` (do not commit): FREE with limit 3 and null -> 3; override 10 -> 10;
  override 0 -> null; FREE with limit 0 -> null; STUDIO with null -> null; STUDIO with 5 -> 5.
- Migration on a throwaway Postgres (own container name and port, removed afterwards): `npx prisma migrate deploy`, then
  `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` exits 0.
  Set `DATABASE_URL` to the throwaway DB on both commands.
- Against that database if you can run the app on a free port (not 3000 or 3100), otherwise say it was not run:
  1. Set 5 GB and 2 events for a Free user; save the common plan limits; the user still has 5 GB and 2 events.
  2. Change the user's plan; the custom limits stay.
  3. The user's third event is refused. Clear both fields: the user follows the plan again.

## Done when
- A custom limit survives a plan change and a save of the common limits, and can be raised, lowered or cleared.
- Uploads, dashboard, billing page and admin screens all use and show the same effective limit.
- A user without a custom limit follows the plan; 0 events means unlimited everywhere.
- Manual storage limits set before this change still apply after the migration.

## Risks
- The migration runs on production at deploy. It only adds nullable columns and copies values. DevOps takes a
  database backup first.
- Free users go from 3 events to unlimited if the admin never saved the plan limits. If they were saved, the stored
  numbers stay until the admin enters 0 in Admin > Settings.
