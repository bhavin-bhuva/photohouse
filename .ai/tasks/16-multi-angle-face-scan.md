# 16. Find my photos: multi-angle face scan

- Branch: `feature/multi-angle-face-scan`
- Builder: Codex · Final review and merge: Claude
- Source: PH-18 (Bhavin: "find the face ... not have much accuracy, sometime it find 2 and some time it find 5 photos
  ... lets make it more accurate by scanning face from all direction")

## Goal
"Find my photos" on a share link matches with one selfie, so a guest is found only in photos where they face the
camera the same way. When done, the guest does a guided camera scan that **checks the head angle live** (straight,
left, right, up, down) and captures each frame only when the face is really at that angle. All frames go to one search, and a gallery face counts as a match when it is close to **any** of the scanned angles.
Results are steadier and find side-on and tilted photos. Uploading photos still works (1 to 5 pictures).

No schema change, no migration, no payment code. One new npm dependency: `@mediapipe/tasks-vision` (Apache-2.0,
runs in the browser; the camera video never leaves the device, only the 5 captured frames are uploaded, as today).
Out of scope (Bhavin, 2026-12-30, follow-up card): saving a guest's face to an account so they can log in and skip
the scan next time.

## Context
- Flow today: `src/app/share/[slug]/FindMyPhotosModal.tsx:113-145` `handleSearch` sends one `File` to
  `searchFaceInGallery(slug, selfieFile)` (`src/app/share/[slug]/actions.ts:400`). The action checks the share
  cookie and link (`:410-443`), creates one `FaceSearchSession` with the selfie key (`:455-465`), uploads the selfie
  to `selfies/{slug}/{uuid}.{ext}` (`:467-476`), loads visible `FaceRecord` embeddings (`:481-492`) and POSTs to the
  face service `/search` (`:511-524`), threshold `FACE_SIMILARITY_THRESHOLD = 0.6` (`:380`).
- Face service `/search` (`services/face-service/main.py:458-546`): downloads one selfie, keeps the best face
  (`_pick_best_face`, `:436`), cosine against every record (`_match_embeddings`, `:484-501`, uses
  `cosine_to_many` in `utils/similarity.py:24`), returns matches >= threshold, or `query_face_detected: false`.
- Why results vary: one ArcFace embedding from one frontal selfie scores low against profile, tilted or
  differently lit faces, so they fall just under 0.6. Several angles and "best score over the angles" fix that
  without lowering the threshold.
- Selfie privacy: the hourly cron `src/app/api/cron/cleanup-face-sessions/route.ts` deletes each
  `FaceSearchSession.selfieS3Key` after 24 h. The schema has one key per session (`prisma/schema.prisma:495-507`),
  so **each frame gets its own `FaceSearchSession` row** (created before upload, same as today). No schema change,
  cron unchanged.
- `runFaceSearch` (`actions.ts:289-373`) and `searchFaceInEvent` (`src/lib/faceService.ts:111`) still send the old
  single `selfie_s3_key`; `runFaceSearch` has no caller. Keep the old field working so they are not broken.
- Live head angle: `@mediapipe/tasks-vision` `FaceLandmarker` with `outputFacialTransformationMatrixes: true` gives a
  4x4 head pose matrix per video frame (`detectForVideo`), runs on the guest's phone in real time (WASM, GPU when
  available). Yaw/pitch come from the rotation part of that matrix. Its WASM files and the
  `face_landmarker.task` model (~3.7 MB) are served from our own `public/` folder, never a third-party CDN, so the
  scan does not depend on or leak to another site.
- Consent: today the guest picks a file, then ticks the privacy box. A live camera must open only **after** the box
  is ticked.
- `next.config.ts` sends no `Permissions-Policy`, so `getUserMedia` is allowed on the HTTPS site. It is not
  available on plain-HTTP non-localhost and is refused when the guest denies permission: fall back to upload.
- i18n: `Translations = typeof en`; new keys go in `en.ts`, `gu.ts`, `ja.ts` (`faceSearch` block,
  `src/lib/i18n/locales/en.ts:405-439`).

## Files
- `services/face-service/utils/similarity.py` - add `max_cosine_over_queries(queries, candidates)`.
- `services/face-service/tests/test_similarity.py` - new, small assert test for that function.
- `services/face-service/main.py` - `/search` accepts several selfie keys, embeds each, matches on the best angle.
- `src/app/share/[slug]/actions.ts` - `searchFaceInGallery(slug, selfieFiles: File[])`.
- `src/app/share/[slug]/FindMyPhotosModal.tsx` - scan step + multi-photo upload fallback.
- `src/app/share/[slug]/FaceScan.tsx` - new client component: camera, live angle check, frame capture.
- `src/lib/headPose.ts` - new, pure: yaw/pitch from the 4x4 matrix + `poseMatches(target, yaw, pitch)`.
- `scripts/check-head-pose.ts` - new assert self-check for `headPose.ts` (run with `npx tsx`).
- `package.json`, `package-lock.json` - add `@mediapipe/tasks-vision` (pin the exact version), and `predev` +
  `prebuild` scripts, both:
  `node -e "require('fs').cpSync('node_modules/@mediapipe/tasks-vision/wasm','public/mediapipe/wasm',{recursive:true})"`
  (the Docker builder runs `npm run build`, so the runner's copied `public/` has them; Dockerfile unchanged).
- `public/mediapipe/face_landmarker.task` - the model file, committed (float16 model from the MediaPipe docs).
- `.gitignore` - ignore `public/mediapipe/wasm/` (copied at build).
- `src/lib/i18n/locales/en.ts`, `gu.ts`, `ja.ts` - new `faceSearch` keys.

## Steps
1. **`utils/similarity.py`**: add
   `max_cosine_over_queries(queries: np.ndarray (Q,D), candidates: np.ndarray (N,D)) -> np.ndarray (N,)` =
   `(l2_normalize(candidates) @ l2_normalize(queries).T).max(axis=1)`; zeros(0) when N == 0. One matrix product, no
   Python loop.
2. **`main.py` `/search`**:
   - `SearchRequest`: `selfie_s3_key: str | None = None`, add `selfie_s3_keys: list[str] = []`. Keys used =
     `selfie_s3_keys or [selfie_s3_key]`; 400 if none or more than 5.
   - Download each key with `run_io` (404 as today if one is missing), run `_detect_query_face` per frame with
     `run_cpu` (sequential is fine: max 5 small frames). Drop frames with no face.
   - Same-person guard: keep the frame whose best face has the highest `det_score` as the anchor; drop any other
     frame whose embedding has cosine < 0.3 to the anchor (someone else walked into the camera). Use
     `cosine_to_many`.
   - No frame with a face: `query_face_detected: false`, as today.
   - `_match_embeddings` takes the `(Q,D)` query array and uses `max_cosine_over_queries`; rest unchanged (filter
     >= threshold, sort descending).
   - Add `query_faces_used: int = 0` to `SearchResponse` (frames kept). Old single-key callers get the same results
     as today (Q = 1).
3. **`tests/test_similarity.py`**: plain asserts (no pytest needed): a candidate equal to the 2nd query scores
   ~1.0; result shape is (N,); N = 0 returns empty. Run it as in Checks.
4. **`actions.ts` `searchFaceInGallery(slug, selfieFiles: File[])`**:
   - Before any DB write, validate at the trust boundary: 1 to 5 files, each `type` starts with `image/`, each
     <= 10 MB; otherwise `{ error: ... }` (plain English, like the other errors here).
   - Make one key per file (`selfies/{slug}/{uuid}.{ext}`, same rule as today), create one `FaceSearchSession` per
     key in one `createMany` **before** uploading (keeps "no selfie without a session row"). Use the first row (look
     it up by its key, or create it first with `create` and the rest with `createMany`) for status and results, as
     the single `session` is used today; the other rows only carry their key for the cron.
   - Upload all frames (`Promise.all` of the existing `PutObjectCommand`), send `selfie_s3_keys` to `/search`.
   - Everything after (match handling, `NO_FACE_DETECTED`, persisting results) stays as is.
5. **`FindMyPhotosModal.tsx`**:
   - Capture step order: privacy notice + checkbox first. Then two buttons, both disabled until agreed:
     **Scan my face** (primary) and **Upload photos** (file input with `multiple`, keep the first 5).
   - **Scan my face** renders `<FaceScan onDone={(files) => ...} onCancel onUnavailable />` (step 5b).
   - After the scan or upload: preview step shows the frames as small thumbnails (object URLs, revoked on reset and
     unmount), then **Search** sends `searchFaceInGallery(slug, files)`. Keep the existing try/catch, error, no-face
     and results steps.
   - Remove the old single-file `capture="user"` input; the scan replaces it.
5b. **`src/lib/headPose.ts`** (pure, no React): `yawPitchFromMatrix(m: number[] /* 16, column-major */)` -> degrees,
   and `poseMatches(target, yaw, pitch)` with these windows (tune on a real phone, keep them in one const):
   straight |yaw| <= 10 and |pitch| <= 10; left / right yaw 20 to 45 one side or the other, |pitch| <= 15; up / down
   pitch 15 to 35, |yaw| <= 15. "Left" means the guest's own left on the mirrored preview: check the sign on a device
   and comment it. `scripts/check-head-pose.ts`: asserts for an identity matrix (straight), a 30 degree yaw matrix
   (left or right), a 25 degree pitch matrix (up or down).
5c. **`FaceScan.tsx`** (client):
   - Lazy-load `@mediapipe/tasks-vision` with `await import(...)` only when the scan starts, so the gallery bundle
     does not grow. `FilesetResolver.forVisionTasks("/mediapipe/wasm")`,
     `FaceLandmarker.createFromOptions(..., { baseOptions: { modelAssetPath: "/mediapipe/face_landmarker.task",
     delegate: "GPU" }, runningMode: "VIDEO", numFaces: 2, outputFacialTransformationMatrixes: true })`. GPU init
     fails on some phones: retry once with `delegate: "CPU"`.
   - `getUserMedia({ video: { facingMode: "user" } })` into a muted, `playsInline`, mirrored `<video>`;
     `requestAnimationFrame` loop calls `detectForVideo(video, now)`.
   - Five targets in order: straight, left, right, up, down. Each shows its prompt and a live hint
     ("turn a little more" / "hold still"). A frame is captured only when **exactly one face** is seen and
     `poseMatches` holds for about 400 ms in a row; then grab the frame to a canvas (longest side <= 1280),
     `toBlob("image/jpeg", 0.9)` -> `File`, short tick, next target. Two faces: "Only you in the frame". No face:
     "Move your face into the circle".
   - Progress "Angle n of 5" with the done angles ticked. After 20 s on one angle show **Skip this angle**; straight
     cannot be skipped; at least 3 angles are needed to finish (else offer retry or upload).
   - Stop all camera tracks and `landmarker.close()` when done, on cancel, on error and on unmount (no camera light
     left on). `getUserMedia`/model load missing or rejected -> `onUnavailable()` (modal shows the upload path).
6. **i18n**: add to `faceSearch` in all three locales: `scanButton`, `uploadPhotosButton`, `scanPoseStraight`,
   `scanPoseLeft`, `scanPoseRight`, `scanPoseUp`, `scanPoseDown`, `scanProgress: (n, total) => string`,
   `scanCancel`, `cameraUnavailable`, `previewHintMulti`, `scanLoading`, `scanHintMore`, `scanHintHold`,
   `scanNoFace`, `scanTwoFaces`, `scanSkip`, `scanNeedMore`. Update `noFaceBody` and `resultsSubtitle(0)` wording to fit
   a scan ("Try the scan again in good light"). gu/ja: translate (short, plain); no English left in them.
   Privacy copy: change "selfie" to "selfie photos" only where it reads wrong; meaning (24 h deletion, not shared)
   must not change.

## Do not touch
- `prisma/schema.prisma`, migrations, the cleanup cron, `FACE_SIMILARITY_THRESHOLD` (stays 0.6), `/index`,
  `/cluster`, indexing and People tab code, `runFaceSearch`, `src/lib/faceService.ts`.
- `next.config.ts`, `Dockerfile`, `docker-compose*.yml`. Do not rebuild or restart any `photohouse-*` container.
- Payments, prod data, `.env*`, secrets, DNS, AWS/R2, the tunnel.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- Python: `python3 -m py_compile services/face-service/main.py services/face-service/utils/similarity.py`, and the
  test in a throwaway container (not a `photohouse-*` one):
  `docker run --rm -v "$PWD/services/face-service:/s" -w /s python:3.12-slim sh -c "pip -q install numpy && python tests/test_similarity.py"`
- `grep -n "capture=\"user\"" src/app/share/[slug]/FindMyPhotosModal.tsx` returns nothing; `grep -n getTracks`
  shows the tracks being stopped.
- `npx tsx scripts/check-head-pose.ts` passes.
- After `npm run build`: `ls public/mediapipe/wasm` lists the WASM files; `git status` does not show them.
- The share page JS does not load MediaPipe until **Scan my face** is pressed (DevTools Network, or grep the
  build output: the tasks-vision chunk is a separate lazy chunk).
- Manual (dev stack on :3000 if it is up, phone or laptop with camera, link with face search on): scan waits on
  each angle until the head is really turned (holding straight on "turn left" never captures), two faces in view
  blocks capture, skip appears after 20 s, camera light goes off after, search returns matches; denying camera shows the upload path; uploading 3
  photos works; 6 files keeps 5; DB has one `FaceSearchSession` row per frame with its `selfieS3Key`.
- Release (DevOps): the face-service image must be rebuilt as well as the app (both changed). After deploy, a scan
  on a share link returns results; `docker logs` of the face service shows no 4xx/5xx on `/search`.

## Done when
- A guest can scan their face from five angles on the share page and get matches based on the best angle.
- Upload of 1 to 5 photos still works; camera denied or unavailable falls back to upload.
- Every uploaded frame has its own `FaceSearchSession` row, so the cron deletes all of them after 24 h.
- Old single-key `/search` calls behave as before.
