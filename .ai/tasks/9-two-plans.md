# 9. Two plans: Free and Pay-as-you-go

- Branch: `feature/two-plans`
- Builder: Codex · Final review and merge: Claude
- Source: PH-11, card 2 of 5 from PH-10 (Bhavin, 2026-12-18)
- Payment and schema files marked **[approval]** below: approved by Bhavin in his own comment on PH-11 (2026-12-18, 12:49
  UTC, answer 1). Answer 2: the Pay-as-you-go storage limit is 10 GB.

## Goal
Replace Free / Pro / Studio with Free and Pay-as-you-go. Every feature is open to both, except AI culling, which is
Pay-as-you-go only and enforced on the server. The super admin sets both plans' limits in one place. Nobody can pay yet
(PH-12): the admin assigns Pay-as-you-go by hand and the old checkout is gone.

## Context
- Names: enum value `PAY_AS_YOU_GO`, setting keys `plan_storage_payg_bytes` and `max_events_payg`, label "Pay-as-you-go".
- **Two sources of plan storage today.** Settings (`getPlanStorageLimits`, `src/lib/platform-settings.ts:124`) drive
  sign-up, plan changes and "save plan limits". `StripePlan.storageBytes` drives the webhook
  (`getStorageLimitForTier`, `src/lib/storage.ts:32`), the pricing page and the admin plan descriptions. Settings win.
- **Culling on upload is not gated at all today**: `savePhotoRecord`
  (`src/app/dashboard/events/[id]/actions.ts:110`) runs it for Free users. Only `triggerManualCulling` (`:819`) checks.
- **Watermark**: `StudioProfile.watermarkEnabled` defaults to true, and only the plan check stops Free downloads from
  being marked. The migration turns it off for Free users and changes the default, *before* the plan check is removed.
- The per-plan face settings (`FACE_INDEXING_*`, `FACE_SEARCH_*`, `FACE_MAX_SEARCHES_*`) are saved by the admin page and
  read by nothing else. Face search is already open to everyone, so these controls are deleted, not renamed.
- Limits: effective = `override ?? plan` (PH-10). Migrated users get their current storage as an override, so they keep it
  whatever the new plan limit is.

## Files
Payment and schema **[approval]**, only the change named here:
- `prisma/schema.prisma` - enum, watermark default, drop `StripePlan.storageBytes` and `maxEvents`
- `prisma/migrations/20261218150000_two_plans/migration.sql` (new) - the SQL in step 1
- `src/app/pricing/page.tsx` - two fixed cards, no checkout
- `src/app/pricing/actions.ts` - delete
- `src/app/dashboard/billing/page.tsx` - plan name and upgrade button only
- `src/app/admin/plans/actions.ts`, `page.tsx`, `PlansClient.tsx` - two tiers; storage and event fields removed

Shared code:
- `src/lib/plans.ts`, `src/lib/storage.ts`, `src/lib/platform-settings.ts`

Server gates:
- `src/app/api/download/[slug]/route.ts`, `src/app/api/download/photo/[photoId]/route.ts`,
  `src/app/api/download/selection/[selectionId]/route.ts`
- `src/app/dashboard/events/[id]/actions.ts`, `src/app/dashboard/events/[id]/settings/actions.ts`,
  `src/app/dashboard/events/[id]/shared-links/customise/actions.ts`

Photographer and customer screens:
- `src/app/share/[slug]/page.tsx`, `src/app/share/[slug]/preview/page.tsx`, `src/app/share/[slug]/Gallery.tsx`
- `src/app/dashboard/page.tsx`, `src/app/dashboard/StorageBanner.tsx`, `src/app/dashboard/profile/page.tsx`
- `src/app/dashboard/events/[id]/page.tsx`, `CullingTab.tsx`, `CullingSettingsModal.tsx`, `settings/page.tsx`
- `src/components/settings/`: `GalleryCustomisationSection.tsx`, `WatermarkSection.tsx`, `CullingSection.tsx`,
  `SharedLinksSection.tsx`
- `src/lib/i18n/locales/en.ts`, `ja.ts`, `gu.ts`

Admin screens:
- `src/app/admin/page.tsx`
- `src/app/admin/settings/actions.ts`, `page.tsx`, `SettingsClient.tsx`
- `src/app/admin/storage/page.tsx`, `StorageClient.tsx`, `StorageChart.tsx`
- `src/app/admin/subscriptions/page.tsx`, `actions.ts`, `SubscriptionsClient.tsx`, `ManualOverridePanel.tsx`
- `src/app/admin/photographers/page.tsx`, `PhotographersClient.tsx`, `[userId]/page.tsx`, `[userId]/DangerZone.tsx`

Other: `scripts/seed-docs-data.ts` (tier name), `CLAUDE.md`, and the plan lines in `.claude/agents/backend-dev.md`,
`code-reviewer.md`, `fix-checker.md`, `planner.md`.

## Steps
1. **Schema and migration.** In `schema.prisma`: `PlanTier` is `FREE`, `PAY_AS_YOU_GO`; `StudioProfile.watermarkEnabled`
   `@default(false)`; remove `storageBytes` and `maxEvents` from `StripePlan`. Migration, exactly this SQL (the planner
   ran it on a scratch Postgres 16 with six kinds of user: results correct, no drift against that schema):
   ```sql
   -- Runs while the old plan names still exist: every step below reads them.

   -- 1. Existing Pro and Studio users keep the storage limit they have today.
   UPDATE "User" u
   SET "storageLimitOverride" = COALESCE(u."storageLimitOverride", u."storageLimit"),
       "storageLimit" = 10737418240 -- 10 GB, the Pay-as-you-go limit
   FROM "Subscription" s
   WHERE s."userId" = u."id" AND s."planTier" IN ('PRO', 'STUDIO');

   -- 2. Free downloads have no watermark today: keep it so until the user turns it on.
   ALTER TABLE "StudioProfile" ALTER COLUMN "watermarkEnabled" SET DEFAULT false;
   UPDATE "StudioProfile" p
   SET "watermarkEnabled" = false
   WHERE NOT EXISTS (
     SELECT 1 FROM "Subscription" s WHERE s."userId" = p."userId" AND s."planTier" IN ('PRO', 'STUDIO')
   );

   -- 3. Remove the old plan settings. Pay-as-you-go starts from the code defaults: 10 GB, no event limit.
   DELETE FROM "PlatformSettings" WHERE "key" IN (
     'plan_storage_pro_bytes', 'plan_storage_studio_bytes', 'max_events_pro',
     'face_indexing_free', 'face_indexing_pro', 'face_indexing_studio',
     'face_search_free', 'face_search_pro', 'face_search_studio',
     'face_max_searches_free', 'face_max_searches_pro', 'face_max_searches_studio'
   );

   -- 4. Old Stripe plans are no longer sold. Limits now live only in PlatformSettings.
   UPDATE "StripePlan" SET "isActive" = false WHERE "tier" IN ('PRO', 'STUDIO');
   ALTER TABLE "StripePlan" DROP COLUMN "storageBytes", DROP COLUMN "maxEvents";

   -- 5. Two plan names.
   CREATE TYPE "PlanTier_new" AS ENUM ('FREE', 'PAY_AS_YOU_GO');
   ALTER TABLE "Subscription" ALTER COLUMN "planTier" DROP DEFAULT;
   ALTER TABLE "Subscription" ALTER COLUMN "planTier" TYPE "PlanTier_new"
     USING (CASE "planTier"::text WHEN 'FREE' THEN 'FREE' ELSE 'PAY_AS_YOU_GO' END)::"PlanTier_new";
   ALTER TABLE "StripePlan" ALTER COLUMN "tier" TYPE "PlanTier_new"
     USING (CASE "tier"::text WHEN 'FREE' THEN 'FREE' ELSE 'PAY_AS_YOU_GO' END)::"PlanTier_new";
   DROP TYPE "PlanTier";
   ALTER TYPE "PlanTier_new" RENAME TO "PlanTier";
   ALTER TABLE "Subscription" ALTER COLUMN "planTier" SET DEFAULT 'FREE';
   ```
   Write the file by hand and run `npx prisma generate`. Never run `migrate dev` against the dev or production DB.
2. **`plans.ts`** (keep it free of DB imports):
   - `export type PlanTier = "FREE" | "PAY_AS_YOU_GO"` and `PLAN_LABEL: Record<PlanTier, string>` ("Free", "Pay-as-you-go").
     Admin screens use both in place of their own unions and label maps.
   - Replace `THEME_ACCESS` / `ANIMATION_ACCESS` with flat lists `GALLERY_THEMES` and `INTRO_ANIMATIONS` (the old
     Studio values). Delete `canUseTheme` and `canUseAnimation` (no callers).
   - `resolveEventLimit(tier, planLimits: Record<PlanTier, number>, override)`: value = `override ?? planLimits[tier]`;
     0 still returns null.
3. **`platform-settings.ts`**: the Pro keys become the two `payg` keys; delete the Studio keys and the nine per-plan face
   keys. Defaults: Free 1 GB, Pay-as-you-go 10 GB (Bhavin), events 0. `getPlanStorageLimits` and `getEventLimits` return
   `Record<PlanTier, ...>`.
4. **`storage.ts`**:
   - `getStorageLimitForTier` returns `(await getPlanStorageLimits())[tier]`; delete `STORAGE_FALLBACK`. Keep the
     function's name and signature: the webhook calls it, so the webhook needs no edit.
   - `PLAN_CULLING_LIMITS`: `FREE` as now, `PAY_AS_YOU_GO` = the old `STUDIO` row.
   - `checkStorageLimit`: also select the plan. `customStorageLimit` is true for an override **or** Pay-as-you-go, with a
     one-line comment: it means "changing plan won't help, contact support".
   - New `getPlanOptions()`: the two `{ value, label, desc }` options, with `desc` = event label and storage from the
     settings. It replaces the three hand-built `planOptions` (photographers list, photographer page, subscriptions).
5. **Server gates**
   - ZIP route: remove the plan check. Keep suspension, expiry, `downloadsEnabled` and `zipDownloadEnabled`.
   - Photo and selection downloads: remove the plan check, so the profile's `watermarkEnabled` decides.
   - `savePhotoRecord`: read the owner's plan with the event and run culling only if
     `getCullingLimits(tier).enabled` too. No subscription row counts as Free. The upload itself must still succeed.
   - `triggerManualCulling`: no change beyond the types.
   - Both gallery actions: validate against the flat lists (**keep refusing unknown values**) and drop the plan lookups.
     `getGalleryCustomisation` has no callers: delete it with its result type rather than adapting it.
6. **Customer gallery**: remove `zipAllowed`, the lock icon and the ZIP prompt from `Gallery.tsx` and both pages. The
   ZIP button depends only on the link's own switches (`showZip`).
7. **Photographer screens**
   - Themes and animations: remove the locks, the notices, `LockIcon` and the `pro` flags. Watermark: remove the notice, and
     the "Pro" mark in `settings/page.tsx`. Share link drawer: ZIP switch always enabled. Drop `plan` props left unused.
   - `?? true` becomes `?? false` for the profile's watermark: `profile/page.tsx:76,93` and
     `settings/page.tsx:276` (`studioWatermarkEnabled`). Leave `:272`, the event's own field.
   - Culling tab, modal and settings section: one check, `plan !== "FREE"`, replaces `isPro` and `isStudio`. Remove
     `PlanBadge`. The settings section has no gate today: for Free, show the same notice and disable its switches and
     run button. The notice text comes from the locale files and links to `/pricing`.
   - Dashboard: `customEventLimit` is also true on Pay-as-you-go (same reason as step 4). Plan names on the dashboard and
     billing page come from `t.pricing.plans`.
8. **Pricing page**: two fixed cards, Free and Pay-as-you-go, with events and storage from the settings (0 events shows
   as unlimited) and the feature list. AI culling is ticked only on Pay-as-you-go. No `StripePlan` query and no price on
   Pay-as-you-go. Its button area shows "Contact support to switch", as a `mailto:` link only when the
   support email setting is filled. Keep "Current plan" and "Get started free". Delete `pricing/actions.ts`: it also
   accepted any price ID; PH-12 writes the new one.
9. **Billing page**: show the link to `/pricing` only to Free users; a Pay-as-you-go user without a Stripe customer sees
   no button. Keep `canManage`, the portal button and invoices, so anyone with an old Stripe subscription can cancel.
10. **Admin**
    - Settings: plan limits form with two storage and two event inputs. Keep the safe-integer check before any write
      and the update of `storageLimit` per tier. Delete the face "Plan controls" block, `PlanToggleRow`, `TIER_BADGE` and
      `saveFacePlanControlsAction`. Keep the global face settings.
    - Plans: tier choice is the two plans; remove the storage and event inputs, validation, card stats and action
      fields, and say "Limits are set in Settings" there. Leave the Stripe calls as they are.
    - Subscriptions: one "Pay-as-you-go users" card instead of the Pro, Studio and revenue cards; remove the Amount and
      Billing columns (no price exists until PH-12). Ignore a `plan` filter that is not one of the two, as the
      photographers page does: an old `?plan=PRO` link would otherwise crash the query.
    - Overview, storage and photographers: two plans in badges, filters, chart and counts.
11. **Texts** in `en`, `ja` and `gu`: `pricing.plans` is `free` and `payg`; features are events, storage, galleries,
    expiry, ZIP, watermark, themes, face search and AI culling (drop the two support promises). Reword `pricing.subtitle`,
    `pricing.trialNote`, `billing.freePlanNote` and `profile.watermark.enabledHint` so none names Pro or Studio as a
    plan or promises checkout. Remove `upgrade.zipTitle`, `upgrade.zipBody`, `pricing.upgrade` and other keys left unused.
12. **`CLAUDE.md`**: update the folder notes, watermark, ZIP and "Plan gating" sections.

Suggested commits: schema and shared code; server gates; photographer screens; admin; pricing and billing; docs.

## Do not touch
- `src/app/api/stripe/`, `src/lib/stripe.ts`, `src/app/dashboard/billing/actions.ts`: they work unchanged.
- Charging, prices per GB, failed payments: PH-12.
- `Event.watermark*`: the event's own watermark settings are saved but no download reads them, on any plan. Existing bug,
  separate card.
- `src/lib/watermark.ts`, `src/lib/cullingService.ts`, the storage override logic from PH-10.
- The `docs/` site, production data, `.env*`, the `photohouse-*` containers.

## Checks
- `npx prisma generate`, `npx tsc --noEmit` clean · `npm run lint` not above 49 (current `main`) · build has `Route (app)`
- `grep -rnE "\"(PRO|STUDIO)\"|isPro|isStudio|zipAllowed|THEME_ACCESS|ANIMATION_ACCESS" src scripts --include=*.ts --include=*.tsx | grep -v generated`
  finds nothing.
- `grep -rnE "\bPro\b|PRO and STUDIO|PRO or STUDIO" src --include=*.ts --include=*.tsx | grep -v generated` finds no plan name.
- Throwaway Postgres 16 (own container name and port, removed afterwards; set `DATABASE_URL` on each command). Apply the
  migrations up to PH-10, add a Free, a Pro, a Studio and a Studio-with-override user, each with a `StudioProfile`, then
  apply this one:
  - Pro and Studio are `PAY_AS_YOU_GO` with their old storage as the override; an existing override is unchanged. Their
    plan limit (`storageLimit`) is 10 GB, also when a Pro storage setting was saved before.
  - Free keeps its limit with no override, and its watermark is off. Pro and Studio keep their watermark setting.
  - `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` exits 0.
- Throwaway `npx tsx` check (do not commit) of `resolveEventLimit`: limit 3 -> 3; override 10 -> 10; override 0 -> null;
  Pay-as-you-go with limit 0 -> null; Pay-as-you-go with limit 5 -> 5.
- Against that database, calling the actions and routes (say so if something could not be run):
  1. Free: the upload is saved, no `CullingJob` is created, and a manual run returns `PLAN_LIMIT`.
  2. Pay-as-you-go: both start culling.
  3. Free: the full ZIP downloads without a watermark; after turning the watermark on, downloads have it.
  4. Free can save the `cinematic` theme; an unknown theme name is refused.

## Done when
- Only Free and Pay-as-you-go exist in the database, admin, pricing and billing, in all three languages.
- A Free user can use everything except AI culling, which the server refuses for manual runs and skips on upload.
- Existing Pro and Studio users are on Pay-as-you-go with the storage limit they had; new ones get 10 GB.
- No existing Free user's downloads gain a watermark.
- Plan limits are set only in Admin > Settings, and every screen shows those values.
- No page can start a Stripe checkout.

## Release notes
- Back up the production database and get Bhavin's OK first. The migration drops two columns and replaces the plan
  names, so the old app version cannot run on the new database: going back means restoring the backup.
