# 2. Photo download name shows %20 and type is always image/jpeg

- Branch: `fix/download-filename-type`
- Builder: Antigravity · Final review and merge: Claude
- Source: audit "small" list (2026-12-16), issue PH-3

## Goal
A single-photo download keeps its real filename (`Wedding 01.png`, not `Wedding%2001.png`) and is sent with the
real content type (PNG as `image/png`), except when a watermark was applied: then the bytes are JPEG and the
type stays `image/jpeg`.

## Context
- The route is `src/app/api/download/photo/[photoId]/route.ts`.
  - `:135` builds `safeFilename = encodeURIComponent(photo.filename)` and `:140` puts it in plain
    `filename="..."`. Browsers do not decode percent-escapes in plain `filename=`, so the user sees `%20`.
  - `:139` hard-codes `"Content-Type": "image/jpeg"`.
- The S3 object already has the right type: uploads are presigned with `ContentType: contentType`
  (`src/lib/s3.ts:54-58`), so the `GetObjectCommand` response at `:102` carries `ContentType`.
- Watermark: `applyWatermark` (`src/lib/watermark.ts:136-174`) re-encodes to JPEG (`.jpeg({ quality: 90 })`), but
  returns the same buffer untouched when `watermarkEnabled === false` (`:141`). It is only called for non-FREE plans
  with a studio profile (`route.ts:119`), and a failure keeps the original buffer (`:128-131`).
- The gallery (`src/app/share/[slug]/Gallery.tsx:155-171`) fetches the route as a blob and sets `a.download` itself,
  so the in-gallery button already shows the right name; the header bug shows when the URL is opened directly, and
  the blob type is wrong. Fixing the header is still the correct fix.
- ZIP routes (`src/app/api/download/[slug]/route.ts:124`, `.../selection/[selectionId]/route.ts:102`) already
  build ASCII-only names with `safeSegment`, so they are not affected.

## Files
- `src/app/api/download/photo/[photoId]/route.ts` - real content type, RFC 6266 filename header.

## Steps
1. At `:102` take `ContentType` as well as `Body` from the `GetObjectCommand` response.
2. Before the watermark block keep `const original = buffer;`. After it:
   `const contentType = buffer !== original ? "image/jpeg" : (ContentType ?? "application/octet-stream");`
   (watermark re-encodes to JPEG; otherwise trust what S3 stored).
3. Replace `safeFilename` (`:135`) with two values:
   - ASCII fallback: `photo.filename.replace(/[^\x20-\x7e]|["\\]/g, "_")`
   - UTF-8 form: `encodeURIComponent(photo.filename).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())`
4. Header: `Content-Disposition: attachment; filename="<fallback>"; filename*=UTF-8''<utf8>` and
   `Content-Type: contentType`. Content-Length and Cache-Control stay.
5. Nothing else in the route changes (auth, expiry, group, suspended checks, watermark call).

## Do not touch
- Any other file. ZIP routes, `Gallery.tsx`, `src/lib/watermark.ts`, `src/lib/s3.ts`, thumbnails.
- No schema change (no new `mimeType` column), no migration, no data update.
- Payments, production data, `.env*`, secrets, R2/AWS config.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- `git diff --stat main` shows only the route file (plus this brief and your review file).
- If a local dev server with a test gallery is available: open the share link, then
  `curl -sI -b "share_<slug>=<cookie>" "http://localhost:3000/api/download/photo/<id>?slug=<slug>"` for a photo
  whose name has a space: `filename="My photo.jpg"; filename*=UTF-8''My%20photo.jpg`, and a PNG on a FREE plan
  returns `image/png`. If not available, say NOT RUN in the PR.

## Done when
- The download header carries the real name (spaces, not `%20`) plus a `filename*` UTF-8 form.
- Content-Type is the stored S3 type, or `image/jpeg` when a watermark was applied.
- The checks above pass, `review-agy.md` is written, and the PR is open with the link on the issue.
