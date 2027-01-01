# Review: 17. Admin: explain why face search missed a photo

## Summary of changes
- `src/lib/faceSearchDiagnosis.ts`: adds pure `explainPhoto(...)` and `VERDICT_TEXT` to pick the best face (highest score, or highest confidence when no scores are available) and return one verdict (`found`, `hidden`, `no-face`, `no-score`, `below-threshold`, or `should-match`).
- `scripts/check-face-search-diagnosis.ts`: adds `node:assert/strict` checks covering every verdict, highest-score selection, highest-confidence fallback, and negative scores beating `null`.
- `src/lib/faceService.ts`: adds `scoreFacesForSelfies(...)` reusing `headers`, `assertOk`, and `bufferToEmbedding` to call `POST /search` with `threshold: -1` and `cache: "no-store"`, returning an empty `Map` when `query_face_detected` is false.
- `src/app/admin/face-search/page.tsx`: adds a read-only, `requireSuperAdmin()`-guarded GET page at `/admin/face-search` that looks up the latest `DONE` scan for a share slug, skips rescoring when frames are expired, missing, or overlap another scan, calls `scoreFacesForSelfies` once for all listed photos' faces, and renders the diagnostic table with signed face crops (`referrerPolicy="no-referrer"`).

## Verification results
- `npx tsc --noEmit`: passed (0 errors, exit code 0).
- `npx tsx scripts/check-face-search-diagnosis.ts`: passed (exit code 0).
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below the `main` baseline of 51 (19 errors, 32 warnings).
- `npx eslint scripts/check-face-search-diagnosis.ts src/app/admin/face-search/page.tsx src/lib/faceSearchDiagnosis.ts src/lib/faceService.ts`: passed (0 errors, 0 warnings).
- `npm run build`: passed (exit code 0), output contains `Route (app)` and lists `├ ƒ /admin/face-search` (dynamic).
- `node` alignment check: confirmed `Buffer.from(uint8Array)` keeps 8-byte alignment after a 1-byte pool allocation, so `bufferToEmbedding` reads 512 floats cleanly.
- `git diff --name-only origin/main...HEAD`: `.ai/tasks/17-face-search-diagnosis.md`, `scripts/check-face-search-diagnosis.ts`, `src/app/admin/face-search/page.tsx`, `src/lib/faceSearchDiagnosis.ts`, and `src/lib/faceService.ts` only (nothing outside the brief or on the never-touch list).

## Ponytail review
**What this change does:**
Adds a read-only super-admin page at `/admin/face-search` so the owner can inspect why a face search found or missed specific photos in a gallery without any agent reading production data. It re-scores the saved scan frames against the listed photos' face records with `threshold: -1` (same model and frames as the original search), explains each photo's verdict, and shows the best face crop for visual comparison of beard and angle.

### Nice to have
1. **Borderline scores can round to `0.60` while labelled below threshold** (`src/app/admin/face-search/page.tsx:120`)
   - **What this is:** The `Rescored / 0.60` cell formats `best.score` with `.toFixed(2)`.
   - **Problem:** A score between `0.595` and `0.599999` is `< 0.6`, so the verdict says `below-threshold`, while the table displays `0.60`.
   - **Fix:** Use `.toFixed(3)` if sharper precision near the cutoff is ever wanted. Matches the brief's "2 decimals" spec as written, so no change required now.
   - **If we skip it:** Rare scores in `[0.595, 0.6)` look tied with `0.60` next to a "below the match threshold" explanation.

**Looks good. Ship.**
Checked `src/app/admin/face-search/page.tsx`, `src/lib/faceSearchDiagnosis.ts`, `src/lib/faceService.ts`, `scripts/check-face-search-diagnosis.ts`, `src/app/share/[slug]/actions.ts`, `services/face-service/main.py`, `services/face-service/utils/similarity.py`, `src/lib/group-visibility.ts`, `src/lib/cloudfront.ts`, `src/lib/storage-client.ts`, `src/lib/embedding.ts`, `src/lib/admin.ts`, `src/app/admin/layout.tsx`, `src/app/admin/AdminShell.tsx`, `src/proxy.ts`, `src/app/api/cron/cleanup-face-sessions/route.ts`, `prisma/schema.prisma`, and `scripts/check-head-pose.ts`.

- **Not checked:** Live browser check against the dev stack with a real camera scan, authenticated photographer redirect, and expired-session DB update (no authenticated dev fixtures or live containers modified during review).

## Re-review (`c32fa72..3be6e5f`)
All three findings from Final review and the optional rounding tweak are addressed cleanly:
1. `no-face` verdict and page note (`src/lib/faceSearchDiagnosis.ts:4`, `src/app/admin/face-search/page.tsx:130-134`) now explain that a missing `FaceRecord` can also mean indexing failed or never ran, and tell the owner to rescan to rule that out.
2. `explainPhoto` (`src/lib/faceSearchDiagnosis.ts:25-41`) now separates visible and hidden faces via `hidden?: boolean` and returns `verdict: "hidden"` with the hidden matching face as `best` when the photo was not found, no visible face reaches the threshold, and a hidden face does. `src/app/admin/face-search/page.tsx:105-115` passes `f.faceCluster?.isHidden ?? false`, and `scripts/check-face-search-diagnosis.ts` covers mixed-visibility group photos (`visibleMiss + hiddenMatch`, `found: true`, `hiddenMatch + match`, `hiddenMiss + visibleMiss`, `hiddenMiss` alone).
3. Scan header (`src/app/admin/face-search/page.tsx:95`) now warns that the latest completed scan may belong to another guest.
4. Score display (`src/app/admin/face-search/page.tsx:120`) now uses `.toFixed(3)`, resolving the earlier `[0.595, 0.6)` rounding note.

**Re-run checks on `3be6e5f`:**
- `npx tsc --noEmit`: passed (0 errors).
- `npx tsx scripts/check-face-search-diagnosis.ts`: passed (exit 0).
- `npx eslint scripts/check-face-search-diagnosis.ts src/app/admin/face-search/page.tsx src/lib/faceSearchDiagnosis.ts src/lib/faceService.ts`: passed (0 errors, 0 warnings).
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below the `main` baseline of 51.
- `npm run build`: passed (exit 0), `Route (app)` lists `├ ƒ /admin/face-search`.

**Verdict: Looks good. Ship.** (PR #52 ready for Final review; only commits after `c32fa72` changed.)
