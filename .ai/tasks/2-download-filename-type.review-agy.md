# Review: 2. Photo download name shows %20 and type is always image/jpeg

## Summary of changes
- `src/app/api/download/photo/[photoId]/route.ts`:
  - Reads `ContentType` alongside `Body` from `GetObjectCommand`.
  - Tracks `original = buffer` before watermarking; sets `Content-Type` to `"image/jpeg"` when `applyWatermark` returns a new buffer, and otherwise uses S3's `ContentType` (falling back to `"application/octet-stream"`).
  - Adds `toJpgFilename` to switch the download filename extension to `.jpg` when watermarked (per Bhavin's decision on PH-3).
  - Replaces percent-encoded `filename="..."` with RFC 6266 / RFC 5987 `filename="<ascii-safe>"; filename*=UTF-8''<utf8>` so spaces stay spaces and non-ASCII names decode properly.
- `src/app/share/[slug]/Gallery.tsx` (added beyond the initial brief per Bhavin's `.jpg` decision on PH-3, which noted the gallery would also need updating):
  - Adds `filenameFromContentDisposition` and updates `triggerDownload` to read the filename from the server's `Content-Disposition` header (`filename*` first, then quoted `filename`, falling back to `photo.filename`).

## Verification results
- `npx tsc --noEmit`: passed (0 errors, exit code 0).
- `npm run lint`: 51 problems (19 errors, 32 warnings) — matches the `main` baseline; 0 problems in `src/app/api/download/photo/[photoId]/route.ts` and no new problems in `src/app/share/[slug]/Gallery.tsx` (only the pre-existing `react-hooks/purity` error in `NewBadge` at line 562).
- `npm run build`: passed (exit code 0, `/tmp/build.log` contains `Route (app)` with `/api/download/photo/[photoId]` and `/share/[slug]`).
- `git diff --stat origin/main...HEAD`: `.ai/tasks/2-download-filename-type.md`, `src/app/api/download/photo/[photoId]/route.ts`, and `src/app/share/[slug]/Gallery.tsx`.

## Ponytail review
**What this change does:**
Updates `GET /api/download/photo/[photoId]` to return the stored S3 `ContentType` (or `"image/jpeg"` when a watermark is actually applied, also rewriting the extension to `.jpg`) and an RFC 6266/5987 `Content-Disposition` header with both an ASCII-safe `filename` and a UTF-8 `filename*`. Updates `triggerDownload` in `src/app/share/[slug]/Gallery.tsx` to read that `Content-Disposition` filename so in-gallery downloads also receive the `.jpg` name when watermarked.

**Looks good. Ship.**
Checked `src/app/api/download/photo/[photoId]/route.ts`, `src/app/share/[slug]/Gallery.tsx` (`triggerDownload` and all its callers at lines 267 and 599), `src/lib/watermark.ts` (`applyWatermark` returning `imageBuffer` unchanged when disabled or JPEG `Buffer` when applied), `src/lib/s3.ts` and `src/lib/multipart.ts` (`ContentType` set at upload), and `src/app/api/download/[slug]/route.ts` (already uses `safeSegment` for ZIP name).

- **Not checked:** Live `curl -I` / browser download against a running dev server on `:3000` (no unit test runner is configured, and `AGENTS.md` forbids starting servers on `3000`/`3100` or touching Docker containers).
