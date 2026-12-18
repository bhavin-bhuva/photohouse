# Review: 9. Two plans: Free and Pay-as-you-go

## Summary of changes
- **Schema & migration** (`prisma/schema.prisma`, `prisma/migrations/20261218150000_two_plans/migration.sql`):
  - Replaced `PlanTier` (`FREE | PRO | STUDIO`) with `FREE | PAY_AS_YOU_GO`.
  - Changed `StudioProfile.watermarkEnabled` default from `true` to `false`.
  - Removed `storageBytes` and `maxEvents` from `StripePlan`.
  - Migration preserves existing `PRO`/`STUDIO` users' storage in `storageLimitOverride`, sets their `storageLimit` to 10 GB (`10737418240`), sets `StudioProfile.watermarkEnabled = false` for non-`PRO`/`STUDIO` users and alters its column default, deletes legacy `PlatformSettings` keys, marks `PRO`/`STUDIO` `StripePlan` rows inactive, drops `storageBytes`/`maxEvents`, and swaps the `PlanTier` enum.
- **Shared plan & limit helpers** (`src/lib/plans.ts`, `src/lib/platform-settings.ts`, `src/lib/storage.ts`):
  - Added `PLAN_LABEL`, `GALLERY_THEMES`, `INTRO_ANIMATIONS` and updated `resolveEventLimit` to `Record<PlanTier, number>`.
  - Switched `PlatformSettings` keys/defaults to `plan_storage_payg_bytes` (10 GB) and `max_events_payg` (`0`), removing Studio and per-plan face settings.
  - Updated `getStorageLimitForTier` to read `getPlanStorageLimits()[tier]` (preserving its signature for `src/app/api/stripe/webhook/route.ts`), updated `PLAN_CULLING_LIMITS`, added `getPlanOptions()`, and set `customStorageLimit` in `checkStorageLimit` to `true` for overrides or `PAY_AS_YOU_GO`.
- **Server gates** (`src/app/api/download/[slug]/route.ts`, `src/app/api/download/photo/[photoId]/route.ts`, `src/app/api/download/selection/[selectionId]/route.ts`, `src/app/dashboard/events/[id]/actions.ts`, `src/app/dashboard/events/[id]/settings/actions.ts`, `src/app/dashboard/events/[id]/shared-links/customise/actions.ts`):
  - Removed plan gates from ZIP download, single-photo watermark, and selection ZIP watermark routes (`StudioProfile.watermarkEnabled` now controls watermarking).
  - Gated `savePhotoRecord` auto-culling on upload using `getCullingLimits(plan).enabled` (no subscription defaults to `FREE`) while keeping photo save intact.
  - Validated `updateEventGallery` and `updateGalleryCustomisation` against `GALLERY_THEMES` and `INTRO_ANIMATIONS`, and removed unused `getGalleryCustomisation`.
- **Photographer, customer, pricing & billing UI** (`src/app/share/[slug]/Gallery.tsx`, `page.tsx`, `preview/page.tsx`, `src/app/dashboard/`, `src/components/settings/`, `src/app/pricing/`, `src/lib/i18n/locales/{en,ja,gu}.ts`):
  - Removed ZIP lock/upgrade prompts in the customer gallery and preview, theme/animation locks in `GalleryCustomisationSection`, watermark Pro notices/badges, and ZIP toggle lock in `SharedLinksSection`.
  - Switched `watermarkEnabled` fallbacks in `profile/page.tsx` and `settings/page.tsx` (`studioWatermarkEnabled`) to `false`.
  - Unified culling UI (`CullingTab`, `CullingSettingsModal`, `CullingSection`) on `plan !== "FREE"`, disabling `CullingSection` controls for Free users with a `/pricing` link.
  - Replaced `src/app/pricing/page.tsx` with two fixed cards backed by `PlatformSettings` and a `mailto:` support contact link when `support_email` is configured; deleted `src/app/pricing/actions.ts`.
  - Updated `src/app/dashboard/billing/page.tsx` so only Free users see the `/pricing` upgrade link while existing Stripe customers keep portal management and invoices.
- **Admin & docs** (`src/app/admin/`, `scripts/seed-docs-data.ts`, `CLAUDE.md`, `.claude/agents/`):
  - Updated Admin Overview, Settings (2-plan storage/event limits; removed per-plan face controls), Plans (removed storage/event fields), Storage, Photographers, and Subscriptions (2-plan stats/table, invalid `?plan=` filter ignored).
  - Updated `en.ts`, `ja.ts`, `gu.ts`, `scripts/seed-docs-data.ts`, `CLAUDE.md`, and `.claude/agents/` docs.

## Verification results (reviewed at `57eb3e6`)
- `npx prisma generate`: passed (Prisma Client 7.4.2).
- `npx tsc --noEmit`: passed (0 errors, exit code 0).
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below the 49 / 51 baseline.
- `npm run build`: passed (`✓ Compiled successfully in 35.0s`, output includes `Route (app)`).
- Legacy-plan & stale-i18n grep checks (`PRO|STUDIO|isPro|isStudio|zipAllowed|THEME_ACCESS|ANIMATION_ACCESS`, `\bPro\b|PRO and STUDIO|PRO or STUDIO`, `zipTitle|zipBody|pricing.upgrade|pricing.monthly|pricing.mostPopular|features.support|features.manager`): 0 matches.
- `npx tsx` check of `resolveEventLimit`: `free 3 -> 3`, `override 10 -> 10`, `override 0 -> null`, `payg 0 -> null`, `payg 5 -> 5`.
- `git diff --stat origin/main...HEAD`: 56 files (matching `.ai/tasks/9-two-plans.md`); nothing on the `Do not touch` list was modified.

## Ponytail review
**What this change does:**
Replaces Free / Pro / Studio with Free and Pay-as-you-go across the database schema, server gates, admin screens, pricing/billing pages, and all three locales, opening ZIP downloads, watermarks, and all gallery themes/animations to both plans while keeping AI culling gated on the server to `PAY_AS_YOU_GO`. Plan limits are unified in Admin > Settings (`PlatformSettings`), checkout is removed in favor of manual admin assignment, and Free users' `StudioProfile.watermarkEnabled` is turned off in the migration before removing the plan check so existing downloads do not gain watermarks unexpectedly.

**Looks good. Ship.**
Checked `.ai/tasks/9-two-plans.md`, `git diff origin/main...HEAD`, `prisma/schema.prisma`, `prisma/migrations/20261218150000_two_plans/migration.sql`, `src/lib/{plans,platform-settings,storage,watermark}.ts`, `src/app/api/download/*`, `src/app/api/stripe/webhook/route.ts`, `src/app/dashboard/{page,actions,CreateEventModal,StorageBanner,billing/page,profile/page,profile/actions,profile/StudioBrandingForm}.tsx`, `src/app/dashboard/events/[id]/{page,actions,CullingTab,CullingSettingsModal,ShareLinksPanel,UploadModal,settings/page,settings/actions,shared-links/customise/actions}.ts*`, `src/components/settings/{CullingSection,GalleryCustomisationSection,SharedLinksSection,WatermarkSection}.tsx`, `src/app/pricing/page.tsx`, `src/app/share/[slug]/{page,preview/page,Gallery}.tsx`, `src/app/admin/{page,plans/*,settings/*,storage/*,subscriptions/*,photographers/*}`, and `src/lib/i18n/locales/{en,ja,gu}.ts`.

- **Not checked:** Interactive browser flows and live PostgreSQL 16 migration / route execution in this review run (Builder reported passing disposable Postgres 16 migration, `migrate diff`, and server action/route checks with local stubs; `npm run e2e` was not run and no dev/prod servers were started or modified).
