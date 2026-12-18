# Review: 8. Individual storage and event limits per user

## Summary of changes
- **Database schema & migration** (`prisma/schema.prisma`, `prisma/migrations/20261218090000_add_user_limit_overrides/migration.sql`):
  - Added nullable `storageLimitOverride` (`BigInt?`) and `maxEventsOverride` (`Int?`) on `User`.
  - Migration adds both columns and backfills `storageLimitOverride` for users whose current `storageLimit` still matches an `AdminActivityLog` `INCREASED_STORAGE_LIMIT` entry.
- **Helpers & defaults** (`src/lib/plans.ts`, `src/lib/platform-settings.ts`, `src/app/(auth)/register/actions.ts`, `CLAUDE.md`):
  - Added `resolveEventLimit` (returns `override ?? (tier === "STUDIO" ? 0 : planLimits[tier])`, mapping `0` to `null`) and `eventLimitLabel` (`"Unlimited events"` for `0`, else `` `${n} events` ``).
  - Updated `SETTING_DEFAULTS` for `max_events_free` and `max_events_pro` to `"0"` (unlimited).
  - Updated `registerAction` so new users start with `(await getPlanStorageLimits()).FREE`.
  - Documented the override behavior in `CLAUDE.md` under Plan gating.
- **Storage & event limit readers** (`src/lib/storage.ts`, `src/lib/multipart.ts`, `src/app/dashboard/actions.ts`, `src/app/dashboard/page.tsx`, `src/app/dashboard/billing/page.tsx`, `src/app/admin/photographers/[userId]/page.tsx`, `src/app/admin/photographers/page.tsx`, `src/app/admin/subscriptions/page.tsx`):
  - Updated `checkStorageLimit`, `completeMultipartUpload`, billing usage display, photographer detail storage bar, and admin storage overview to resolve effective storage as `storageLimitOverride ?? storageLimit`.
  - Replaced duplicated tier maps in `createEventAction`, `DashboardPage`, and `BillingPage` with `resolveEventLimit`, and used `eventLimitLabel` in admin plan option descriptions.
  - Updated `createEventAction` error message to `"Your account allows up to ${limit} events."`.
- **Admin UI & actions** (`src/app/admin/storage/actions.ts`, `src/app/admin/storage/page.tsx`, `src/app/admin/storage/StorageClient.tsx`, `src/app/admin/settings/actions.ts`, `src/app/admin/settings/SettingsClient.tsx`):
  - Replaced `increaseLimitAction` with `setUserLimitsAction(targetUserId, { storageBytes, maxEvents }, reason)` with `requireSuperAdmin()`, positive integer byte validation or `null`, `0..1_000_000` integer event validation or `null`, and `SET_USER_LIMITS` activity logging.
  - Updated `UserLimitsModal` and `StorageTable` to allow setting, lowering, and clearing both overrides and to show a `Custom` badge when either override is set.
  - Updated `PlanLimitsSection` and `savePlanLimitsAction` to allow `0` for event limits (`Number.isInteger(v) && v >= 0`).

## Verification results
- `npx prisma generate`: passed (Prisma Client 7.4.2 generated).
- `npx tsc --noEmit`: passed (0 errors, exit code 0).
- `npm run lint`: 49 problems (19 errors, 30 warnings) — below the `main` baseline of 51 (19 errors, 32 warnings).
- `npm run build`: passed (exit code 0, output includes `Route (app)`).
- `grep -rn "storageLimit" src --include=*.ts --include=*.tsx | grep -v generated`: every limit reader uses `storageLimitOverride ?? storageLimit`; only plan writers (`admin/settings/actions.ts`, `admin/photographers/actions.ts`, `admin/subscriptions/actions.ts`, `api/stripe/webhook/route.ts`) and `register/actions.ts` write `storageLimit`.
- `npx tsx -e` check on `src/lib/plans.ts`: all 8 assertions passed (`resolveEventLimit` for FREE/STUDIO with `null`, `0`, positive overrides, and `eventLimitLabel` for `0` and `3`).
- Throwaway PostgreSQL 16 (`postgres:16-alpine`): all 34 migrations applied cleanly via `npx prisma migrate deploy`, and `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` exited 0 (`No difference detected`).
- `git diff --name-only origin/main...HEAD`: 20 files, all matching `.ai/tasks/8-individual-limits.md`; `src/app/dashboard/billing/page.tsx` only modifies the limit lines (71–80 + import); nothing on the never-touch list was modified.

## Ponytail review
**What this change does:**
Adds nullable `storageLimitOverride` and `maxEventsOverride` columns on `User` so super admins can set, lower, or clear per-user limits in Admin → Storage without plan changes or plan-limit saves overwriting them. Every storage and event limit reader now resolves `override ?? plan`, new accounts start with the admin-configured Free storage limit, and `0` means unlimited events by default.

**Looks good. Ship.**
Checked `.ai/tasks/8-individual-limits.md`, `git diff origin/main...HEAD`, `prisma/schema.prisma`, `prisma/migrations/20261218090000_add_user_limit_overrides/migration.sql`, `src/lib/plans.ts`, `src/lib/platform-settings.ts`, `src/lib/storage.ts`, `src/lib/multipart.ts`, `src/app/(auth)/register/actions.ts`, `src/app/dashboard/actions.ts`, `src/app/dashboard/page.tsx`, `src/app/dashboard/billing/page.tsx`, `src/app/admin/storage/*`, `src/app/admin/settings/*`, `src/app/admin/photographers/*`, `src/app/admin/subscriptions/*`, and all callers of `storageLimit`, `getEventLimits`, and `checkStorageLimit`.

- **Not checked:** Interactive browser flow and live server actions against PostgreSQL (`npm run e2e` was not run and no server was started on ports 3000/3100 per `AGENTS.md`).
