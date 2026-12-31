# Review (Antigravity) — 16. Multi-angle face scan (PH-18)

- Branch: `feature/multi-angle-face-scan`
- Reviewed commit: `8152b1cc6266b813a45cbc8e0df74756911d3118`
- Reviewer: Reviewer (Antigravity)

What this change does: Adds a consent-gated, five-angle guided camera scan (MediaPipe Face Landmarker running locally in the browser) and 1–5 photo upload fallback to the share-page "Find my photos" flow. Updates the face service `/search` endpoint to accept up to 5 selfie keys, filter out frames with a different person, and match gallery faces using the best similarity across the scanned angles. Creates one `FaceSearchSession` row per uploaded frame before uploading so the existing 24-hour cleanup cron deletes all of them without any schema change.

## Checks run
- `npx tsc --noEmit`: passed (exit 0)
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below the baseline of 51; 0 problems in the changed files
- `npm run build`: passed (exit 0), `Route (app)` present
- `ls public/mediapipe/wasm`: WASM files copied during `prebuild` (63 MB); `git status --short` clean (ignored by `.gitignore`)
- Lazy chunk check: `@mediapipe/tasks-vision` lives in its own chunk (`.next/static/chunks/eb35020afb86b25b.js`, 164 KB), loaded via dynamic import inside `FaceScan.tsx`
- `npx tsx scripts/check-head-pose.ts`: passed
- `python3 -m py_compile services/face-service/main.py services/face-service/utils/similarity.py`: passed
- Similarity test in `python:3.12-slim` container: `tests/test_similarity.py` passed
- `grep -n 'capture="user"' src/app/share/[slug]/FindMyPhotosModal.tsx`: no matches
- `grep -n getTracks src/app/share/[slug]/FaceScan.tsx`: tracks stopped on cleanup (lines 61 and 133)
- Scope check: only files in the brief were changed; nothing on the "Do not touch" list was modified
- Model file check: `public/mediapipe/face_landmarker.task` is 3.6 MB (3,758,596 bytes), valid Zip/task archive

## Findings

### Must fix

1. **Modal and scan text disappears when gallery theme and device theme differ** (`src/app/share/[slug]/FindMyPhotosModal.tsx:162`, `:187-194`, `:208-217`; `src/app/share/[slug]/FaceScan.tsx:164-187`)
   - **What this is:** The modal uses `createPortal(modal, document.body)`, outside `<GalleryRoot>`'s text-color wrapper. `globals.css:146-150` sets `body` text color from the OS theme (`#FAFAFA` in dark mode, `#0A0A0A` in light mode).
   - **Problem:** The modal panel sets `background: 'var(--theme-surface)'` without setting `color: 'var(--theme-text)'`. When a photographer uses the `minimal` (light) gallery theme (`#F8F8F6`) and a guest's phone is in dark mode (`#FAFAFA`), all text without an explicit color — the entire `FaceScan` UI, the `Upload photos` button, `Check your photos`, `previewHintMulti`, and the `cameraUnavailable` alert — renders near-white on near-white. The reverse happens on `dark`/`cinematic` galleries when the guest's phone is in light mode (near-black on near-black). The `Upload photos` button also uses bare `border` without `var(--theme-border)`.
   - **Fix:** Add `color: 'var(--theme-text)'` to the modal panel's `style` at `FindMyPhotosModal.tsx:162`, and `style={{ borderColor: 'var(--theme-border)' }}` on the `Upload photos` button at `:192`.
   - **If we skip it:** Guests cannot read the scan instructions, live hints, upload button, or cancel/skip controls whenever their device theme does not match the gallery theme.

2. **Five 10 MiB photos exceed the 50 MB server action limit** (`src/app/share/[slug]/actions.ts:409-413`)
   - **What this is:** `searchFaceInGallery` allows up to 5 files of up to `10 * 1024 * 1024` bytes (10 MiB) each, while `next.config.ts:28` caps server action bodies at `'50mb'` (which must stay unchanged per the brief).
   - **Problem:** Uploading 5 files near 10 MiB each exceeds the 50 MB limit once multipart form overhead is added. Next.js rejects the request before `searchFaceInGallery` runs, so the modal's `catch` shows the generic `Search failed. Please try again.` error.
   - **Fix:** Enforce a combined size limit inside `actions.ts:409-413` (for example `totalBytes <= 45 * 1024 * 1024`, or lower the per-file cap to `9 * 1024 * 1024`), and update the returned message to match (and optionally reject before uploading in `FindMyPhotosModal.tsx`).
   - **If we skip it:** Guests who upload 5 large phone photos hit an opaque failure message instead of a clear size limit error.

### Should fix

3. **One unreadable or empty photo crashes the whole `/search` request with HTTP 500** (`services/face-service/main.py:521`; `src/app/share/[slug]/actions.ts:409-413`)
   - **What this is:** Guests can upload 1–5 files matching `image/*`. The face service loops through all keys and runs `_detect_query_face` (Pillow decode + InsightFace) on each.
   - **Problem:** `actions.ts:411` accepts 0-byte files, `image/svg+xml`, and `image/heic` (which `Pillow==10.1.0` in `services/face-service/requirements.txt` cannot decode). In `services/face-service/main.py:521`, `_detect_query_face` has no `try/except`, so one bad or HEIC file raises `UnidentifiedImageError`/`OSError` and returns HTTP 500 — throwing away any valid selfies in the same search.
   - **Fix:** Reject `file.size === 0` in `actions.ts:411`. In `services/face-service/main.py:521`, catch `(UnidentifiedImageError, OSError)` around `_detect_query_face` and skip the unreadable frame (treat as `best = None`). If every frame is skipped, `/search` cleanly returns `query_face_detected: false` with HTTP 200.
   - **If we skip it:** A single empty, corrupted, SVG, or HEIC photo causes the entire search to fail with HTTP 500.

4. **Clicking "Skip this angle" during frame capture skips two angles** (`src/app/share/[slug]/FaceScan.tsx:88-92`, `:111-121`)
   - **What this is:** After 20 s on a non-straight angle, `Skip this angle` appears. When the pose is held for 400 ms, `detect()` hides the button via React state and starts the async `capture()` (`toBlob`).
   - **Problem:** If the user taps Skip before React hides the button or while `toBlob` is running, `skip.current()` calls `advance()` immediately (moving e.g. from `left` to `right` and starting a 20 s timer). When `capture().then(...)` finishes, it does not check whether the active angle already changed: it still pushes `left.jpg`, marks `left` done, overwrites `timer` (losing the 20 s timer handle), and schedules a second `advance()` 350 ms later that jumps past `right`.
   - **Fix:** Capture `const captured = current;` before calling `capture(...)`, clear `skip.current = null;` while capturing (or restore it in `advance()`), and guard the `.then()` callback with `if (stopped || captured !== current) return;`.
   - **If we skip it:** A late tap on Skip can silently skip the next pose and leak the skip timeout.

### Nice to have

5. **Minor locale wording drift in `gu.ts` and `ja.ts`** (`src/lib/i18n/locales/gu.ts:427-435`, `src/lib/i18n/locales/ja.ts:427-435`)
   - **What this is:** `en.ts` updated `changePhoto` to `"Start over"` and pluralized `privacyTitle`/`privacyStoredItem`/`privacyVisibilityItem` to `"selfie photos"`.
   - **Problem:** `gu.ts` and `ja.ts` still keep the old `"Use a different photo"` wording for `changePhoto` and singular `"selfie"` in the privacy bullets.
   - **Fix:** Align `changePhoto` and the privacy bullet wording in `gu.ts` and `ja.ts` with `en.ts`.
   - **If we skip it:** Non-English guests see slightly inconsistent wording after a multi-angle scan.

6. **Extra `mask_tracker` WASM files copied into `public/mediapipe/wasm`** (`package.json:22-23`)
   - **What this is:** `predev`/`prebuild` copy the entire `node_modules/@mediapipe/tasks-vision/wasm` directory (63 MB).
   - **Problem:** About 36 MB of that directory is `mask_tracker_wasm_*`, which `FaceLandmarker` does not use.
   - **Fix:** Optionally copy only `vision_wasm_*` files to keep the Docker image smaller.
   - **If we skip it:** No functional issue; the runner image is just ~36 MB larger.

Verdict: fix 1, 2, 3, and 4 first.
Not checked: live camera capture, mirrored left/right sign on a real device, camera light shutdown in a real browser, real-world match accuracy, S3 upload/session rows end to end, and running the real `face-service` container (no camera or dev gallery available in this environment).

## Re-review (`8d03341`)

All 4 must-fix/should-fix findings from the first review are resolved cleanly:
1. `FindMyPhotosModal.tsx:169` sets `color: 'var(--theme-text)'` on the portaled panel and `:198` sets `borderColor: 'var(--theme-border)'` on the Upload photos button.
2. `FindMyPhotosModal.tsx:99-104` and `actions.ts:411-413` reject empty files and enforce 10 MiB per image and 45 MiB total (with localized `uploadSizeError` in `en`, `gu`, and `ja`), leaving headroom under the 50 MB server action limit without touching `next.config.ts`.
3. `services/face-service/main.py:20`, `:522-525` catches `(UnidentifiedImageError, OSError)` per frame and skips unreadable/HEIC/SVG images instead of returning HTTP 500.
4. `FaceScan.tsx:84-96`, `:117-125` attaches `skipAngle` only after the 20 s timeout, clears `skip.current = null` on capture/skip, and guards the `capture().then()` callback with `if (stopped || captured !== current) return;`.

### Re-review checks
- `npx tsc --noEmit`: passed
- `npx eslint` on all changed TS/TSX files: passed (0 errors, 0 warnings)
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below baseline 51
- `npm run build`: passed (`Route (app)` present); `git status --short` clean
- `npx tsx scripts/check-head-pose.ts`: passed
- `python3 -m py_compile services/face-service/main.py services/face-service/utils/similarity.py`: passed
- Scope check: still only files in the brief; nothing on the Do not touch list modified

Looks good. Ship.
Not checked: live camera capture, mirrored left/right sign on a real device, camera light shutdown in a real browser, real-world match accuracy, S3 upload/session rows end to end, and the running `face-service` container.

## Re-review 2 (`4a86e08`)

All 5 final-review fixes from PR #51 are resolved cleanly:
1. `@mediapipe/tasks-vision` pinned to `0.10.35` in `package.json` and `package-lock.json`. Fresh `npm ci` + `npm run build` confirmed `odml.pa.googleapis` has 0 matches in `.next/static`, `public/mediapipe`, and `node_modules/@mediapipe/tasks-vision`. `public/mediapipe/wasm` is now 33 MB (`vision_wasm_*` + `vision_wasm_nosimd_*`; no `mask_tracker` files).
2. `FaceScan.tsx:102` raises the detection gap reset from `300` ms to `1000` ms so slow phones (including CPU fallback) can capture consecutive matching frames.
3. `services/face-service/utils/similarity.py:102-109` adds `consistent_queries(embeddings, detection_scores)` (anchoring on the face with the most agreeing frames at cosine `>= 0.3`, breaking ties by `det_score`, with `np.fill_diagonal(agrees, True)`). `main.py:541` uses it, and `tests/test_similarity.py` covers both the 4-vs-1 friend outlier case and tie-breaking.
4. `src/app/share/[slug]/actions.ts:462-464` creates rows 2..N as `PENDING`, and `src/app/admin/settings/actions.ts:314` filters `status: { not: "PENDING" }` on `searchesToday` only. `selfiesPendingDeletion` and the 24-hour cleanup cron still cover all rows.
5. `src/app/share/[slug]/actions.ts:411`, `:474` allows empty `file.type` (while still rejecting non-empty non-`image/*` types) and restores `ContentType: file.type || "image/jpeg"`.

### Re-review 2 checks (after `npm ci` for `0.10.35`)
- `npx tsc --noEmit`: passed
- `npx eslint` on all changed TS/TSX files (including `src/app/admin/settings/actions.ts`): passed (0 errors, 0 warnings)
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below baseline 51
- `npm run build`: passed (`Route (app)` present); `public/mediapipe/wasm` copied (33 MB, gitignored); `@mediapipe/tasks-vision` remains a separate lazy chunk (`d51c077a432d91ae.js`, 133 KB)
- Telemetry grep (`grep -rl odml.pa.googleapis .next/static public/mediapipe node_modules/@mediapipe/tasks-vision`): 0 matches
- `npx tsx scripts/check-head-pose.ts`: passed
- `python3 -m py_compile services/face-service/main.py services/face-service/utils/similarity.py`: passed
- `services/face-service/tests/test_similarity.py` in `python:3.12-slim`: passed
- Scope check: only brief files + the approved one-line filter in `src/app/admin/settings/actions.ts`; no schema, payment, `.env`, or secrets changes

Looks good. Ship.
Not checked: live camera capture, mirrored left/right sign on a real device, camera light shutdown in a real browser, CPU fallback frame speed, live network traffic, real-world match accuracy, S3 upload/session rows end to end, and the running `face-service` container.
