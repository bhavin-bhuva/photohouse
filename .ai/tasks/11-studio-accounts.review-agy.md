# Review — 11. Studio accounts (PH-13)

- Reviewer: Antigravity (fresh `ponytail-review`)
- Branch: `feature/studio-accounts` (reviewed commit `668e2e9`)
- Brief: `.ai/tasks/11-studio-accounts.md`

## What this change does

Adds `StudioRole`, `Studio`, and `StudioMember` (unique `userId`, one studio per person) plus a required `Event.studioId` column backfilled from `Event.userId` (`st_<userId>` / `sm_<userId>`). Introduces `eventAccess(userId)` and `studioIdFor(userId)` in `src/lib/studio-access.ts` and replaces dashboard, preview, selection-download, upload-presign, and multipart event authorization checks with live studio-membership queries. Updates signup, event creation, and seed scripts to attach studios, and adds an optional two-studio isolation check to `scripts/e2e/share-flow.ts`.

## Findings

No must-fix or should-fix findings.

### Nice to have

1. **Unused `userId` fields left in four `select` clauses** (`src/app/dashboard/events/[id]/culling/actions.ts:120`, `src/app/dashboard/events/[id]/selections/page.tsx:22`, `src/app/dashboard/events/[id]/selections/actions.ts:19`, `src/app/dashboard/events/[id]/shared-links/customise/actions.ts:19`)
   - **What this is:** Queries that used to compare `event.userId !== session.user.id` in JS.
   - **Problem:** Those four `select` clauses still fetch `userId` even though nothing reads it after moving the check into `eventAccess(...)`.
   - **Fix:** Drop `userId` from those four `select` objects (can be done in PH-14 or a small follow-up).
   - **If we skip it:** Zero runtime or security impact; just four extra columns fetched per query.

## Checks run

- `npx tsc --noEmit`: passed (exit 0).
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below the `main` baseline of 51 (19 errors, 32 warnings).
- `npm run build`: passed (exit 0), printed `Route (app)`.
- Grep `grep -rnE "userId: ?session\.user\.id|event: \{ userId|\.userId !== session" src --include="*.ts" --include="*.tsx"`: confirmed every remaining hit is storage, subscription, branding, or payer (`Event.userId`), not an event authorization check.
- Broad `userId`/`ownerId`/`studioId` grep across `src/app/dashboard`, `src/app/api/preview`, `src/app/api/download/selection`, `src/app/share/[slug]/preview`, `src/lib/s3.ts`, and `src/lib/multipart.ts`: no missed access checks.
- Do-not-touch check: `git diff origin/main...HEAD --stat` confirms no payment/billing, `src/lib/storage.ts`, `src/lib/photo-cleanup.ts`, `src/app/admin/**`, S3 key formats, or customer share-auth files were touched.
- Migration SQL review: matches `prisma/schema.prisma` (enum, tables, `DEFAULT CURRENT_TIMESTAMP`, unique `StudioMember_userId_key`, `Event_studioId_idx`, `ON DELETE CASCADE` on `StudioMember`, `ON DELETE RESTRICT` on `Event`, wrapped in `BEGIN`/`COMMIT`, deterministic `st_`/`sm_` backfill with no extensions needed).

## Notes for final review

- **`/security-review` is required** at final review per the brief and PH-13 description.
- `src/app/dashboard/page.tsx:52` and `src/app/dashboard/actions.ts:32` remain consistent while each studio has one owner; PH-14 (team members) must reconcile payer/owner fields (`savePhotoRecord`, `deletePhotoAction`, `bulkDeletePhotosAction`, `deleteEventAction`, `completeMultipartUpload`, `createEventAction`, `getPresignedUploadUrl`, `getPresignedCoverUploadUrl`, and `subscription`/`studioProfile` lookups) to the studio owner's account rather than `session.user.id`.
- `src/app/dashboard/events/[id]/shared-links/customise/actions.ts:71` checks `event: eventAccess(session.user.id)` (studio-scoped, not same-event-scoped); pre-existing and safe across studios.

## Verdict

Looks good. Ship.
Lean: -4 unused `select` fields possible.
Not checked: `prisma migrate diff` locally (requires `--shadow-database-url`) and live `npm run e2e` (shared dev stack not touched by reviewer; verified against isolated PostgreSQL 16 + simulated S3 by Builder in `668e2e9`).
