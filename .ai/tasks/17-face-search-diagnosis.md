# 17. Admin: explain why face search missed a photo

- Branch: `feature/face-search-diagnosis`
- Builder: Codex · Final review and merge: Claude
- Source: PH-19 (Bhavin: "There are 8 photos of me in the event, but face search only found 5. Could you check
  whether my beard or the angle of my face in the missing photos might explain why it missed them?")

## Goal
Nobody can say today why a face search missed a photo: the search keeps only the matched photo IDs, not scores, and
agents may not read production data. When done, a super admin (Bhavin) opens `/admin/face-search`, enters the share
link slug and the file names of the photos he expected, and sees for each photo **why** it was or was not found:
hidden from the link, no face detected when the photo was indexed, or faces found but the best score was under 0.60
(with the score, the detection confidence and face size, and a crop of the best face next to one from a found photo).
Bhavin reads his own data in the admin; no agent touches production.

Read only: no schema change, no migration, no payment code, no face-service change, nothing written to the database
or storage.

## Context
- The search: `searchFaceInGallery` (`src/app/share/[slug]/actions.ts:400-595`). It writes one `FaceSearchSession`
  row per scan frame in one `createMany` (`:459-465`, same `slug`, same `createdAt`, first row `status` SEARCHING then
  DONE and owns `matchedPhotoIds`, the others stay PENDING), uploads the frames to `selfies/{slug}/{uuid}.jpg`
  (`:467-474`), searches only faces that are not in a hidden cluster and not in a photo group hidden from the link
  (`:479-491`, `hiddenGroupIdsForEvent`/`outsideGroups` from `src/lib/group-visibility.ts:16-24`), posts to the face
  service `/search` with `threshold: 0.6` (`:511-524`, `FACE_SIMILARITY_THRESHOLD` `:380`) and saves only
  `matchedPhotoIds` / `matchedClusterIds` (`:588-591`).
- Face service `/search` (`services/face-service/main.py:507-552`): embeds each frame, keeps the frames that agree
  (`consistent_queries`, `utils/similarity.py:102-109`), scores each record as its best cosine over the frames and
  returns records with `similarity >= threshold`. `threshold` has no lower bound (`main.py:465`), so calling it again
  with the **same frame keys** and `threshold: -1` returns the exact score of every face the original search saw.
  Same model, same frames, same embeddings: the scores are the ones the original search used.
- Indexing (`main.py:374-384`): a face is stored as a `FaceRecord` only when its detection score is >= 0.7
  (`DET_SCORE_THRESHOLD`, `:342`). A strongly turned, tilted, small, blurred or covered face often scores under that
  and is never stored, so no search can find it. `FaceRecord` (`prisma/schema.prisma:439-460`) keeps `confidence`,
  the bounding box and `cropS3Key`; it does not keep head angle, and nothing measures a beard.
- Frames and session rows live 24 h: the hourly cron `src/app/api/cron/cleanup-face-sessions/route.ts` deletes both
  after `expiresAt`. After that the original scores cannot be recomputed; the page says so and asks for a new scan.
- Admin pages: server components that call `requireSuperAdmin()` first and read `searchParams` (pattern:
  `src/app/admin/events/page.tsx:28-40`); the admin layout also checks (`src/app/admin/layout.tsx`). Admin pages use
  plain English text, not `t.*` (events and storage pages have no i18n).
- Images to the browser: signed URLs from `getCloudfrontSignedUrl(key)` (`src/lib/cloudfront.ts:125`), never the key.
  Embedding bytes to floats: `bufferToEmbedding` (`src/lib/embedding.ts:12`). Face service call pattern with headers
  and `assertOk`: `src/lib/faceService.ts:56-135`.

## Files
- `src/lib/faceSearchDiagnosis.ts` - new: pure `explainPhoto(...)` that turns one photo's facts into a verdict.
- `scripts/check-face-search-diagnosis.ts` - new: assert self-check for `explainPhoto` (run with `npx tsx`).
- `src/lib/faceService.ts` - new export `scoreFacesForSelfies(keys, bucket, eventId, records)`: `/search` with
  `threshold: -1`, returns `Map<faceRecordId, similarity>`. Reuses `headers` and `assertOk`.
- `src/app/admin/face-search/page.tsx` - new: super-admin page (GET form + report table).

## Steps
1. **`src/lib/faceSearchDiagnosis.ts`**: export
   `explainPhoto(p: { found: boolean; hiddenFromLink: boolean; faces: { confidence: number; widthPx: number; score: number | null }[] }, threshold = 0.6)`
   returning `{ verdict, best }` where `best` is the face with the highest score (or highest confidence when no
   scores) and `verdict` is the first that applies:
   - `found` -> `"found"`;
   - `hiddenFromLink` -> `"hidden"` (photo in a group hidden from this link, or all its faces in hidden clusters);
   - `faces.length === 0` -> `"no-face"` (no face passed detection at indexing: likely turned or tilted head, small,
     blurred or covered face);
   - best score `null` -> `"no-score"` (scan frames expired, scores unknown);
   - best score `< threshold` -> `"below-threshold"`;
   - otherwise `"should-match"` (score is over the line now: the photo was indexed or re-clustered after the search).
   Plus a `VERDICT_TEXT` record with one plain sentence per verdict.
2. **`scripts/check-face-search-diagnosis.ts`**: `node:assert/strict` cases, one per verdict, plus "best face is the
   highest score, not the first". Same style as `scripts/check-head-pose.ts`.
3. **`src/lib/faceService.ts` `scoreFacesForSelfies`**: POST `/search` with `selfie_s3_keys: keys`,
   `selfie_s3_bucket`, `event_id`, `embeddings` (only the faces of the chosen photos, via `bufferToEmbedding`),
   `threshold: -1`. If `query_face_detected` is false return an empty map and let the page say "no face in the scan".
   Do not change `searchFaceInEvent` or the share action.
4. **`src/app/admin/face-search/page.tsx`** (server component, `await requireSuperAdmin()` first line):
   - GET form: `slug` (text) and `files` (textarea, one file name per line, max 20). No client component needed.
   - With `slug`: load the `SharedLink` (`id`, `groupVisibilityOverrides`, `event.id`); unknown slug -> message.
   - Latest scan: newest `FaceSearchSession` for the slug with `status: "DONE"`; its frames = every row with that
     slug and `createdAt` within 5 s of it that has a `selfieS3Key`. Show scan time, frame count, and whether it has
     expired (`expiresAt < now` -> say "scan frames deleted after 24 h: do a new scan on the gallery, then reload";
     scores stay `null`).
   - Photos: `matchedPhotoIds` of that scan (found) plus every `Photo` of the event with `status: "READY"` whose
     `filename` is in `files` (typed names that match nothing, or match more than one photo, are listed as such).
   - Per photo: hidden group (`hiddenGroupIdsForEvent` + `isInGroups`), its `FaceRecord`s (`confidence`, bbox width
     `boundingBoxX2 - boundingBoxX1`, `cropS3Key`, cluster `isHidden`), and scores from one
     `scoreFacesForSelfies` call for all faces of all listed photos (skip when frames are expired or missing).
   - Render a table: file name, found yes/no, verdict sentence, faces detected, best score (2 decimals) vs 0.60, best
     face confidence, best face width in px, and a small crop image of the best face
     (`getCloudfrontSignedUrl(cropS3Key)`). Only the best face per photo is shown; other guests' faces appear only as
     the count.
   - Under the table, one note: "Score is how close the face is to your scan (0.60 needed). The system does not
     measure beard or head angle: compare the crops of found and missed photos. No-face and low-confidence photos
     usually mean a turned or tilted head, a small or blurred face, or something covering it."
   - No sidebar entry (direct URL). No `AdminActivityLog` write (read only).
5. Never log embeddings, selfie keys or crop keys; never send a key to the browser.

## Do not touch
- `services/face-service/**`, `src/app/share/[slug]/actions.ts`, the cleanup cron, `prisma/schema.prisma`,
  migrations: no behaviour change to search, indexing or retention.
- Payments, production data, `.env*`, secrets, DNS, AWS/R2, the tunnel. Build and test only against the dev stack.
- No threshold change in this card. If the report shows near-misses (0.5-0.6) or no-face photos, that is a follow-up
  card Bhavin decides on.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)` and lists `/admin/face-search`
- `npx tsx scripts/check-face-search-diagnosis.ts` exits 0.
- Dev stack: an event with face indexing and a share link with face search on; do a scan on the gallery; open
  `/admin/face-search?slug=<slug>&files=<a found file>%0A<a file without you>`: found row says found with a score
  >= 0.60 and a crop; the other row shows a score under 0.60 or "no face". As a photographer (not super admin) the
  URL redirects away. After setting that session's `expiresAt` in the past on the dev DB, the page says the frames
  expired and shows no scores.

## Done when
- Bhavin can open `/admin/face-search`, enter the slug and the three missed file names, and read for each of the 8
  photos whether it was hidden, had no detected face, or scored under 0.60 (and how far under), with face crops to
  compare beard and angle himself.
- Nothing is written to the database or storage by the page, and no agent reads production data.
