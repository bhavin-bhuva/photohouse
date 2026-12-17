# 4. Face search spins forever on the share page

- Branch: `fix/face-search-body-limit`
- Builder: Codex · Final review and merge: Claude
- Source: PH-8 (Bhavin: "upload or click my selfie to do face search, it keeps spinning")

## Goal
On a share link, "Find my photos" with a normal phone selfie (often 1-5 MB) hangs on the spinner. When done, the
search returns matches (or a clear error), and the modal never spins forever.

## Context
- Production log (`docker logs photohouse-prod-app-1`) shows, on each attempt:
  `Error: Body exceeded 1 MB limit. ... statusCode: 413` (then `uncaughtException`).
- The selfie goes through a server action as a `File`: `src/app/share/[slug]/FindMyPhotosModal.tsx:118` calls
  `searchFaceInGallery(slug, selfieFile)` (`src/app/share/[slug]/actions.ts:398`).
- `next.config.ts:12-14` sets `experimental.serverActions.bodySizeLimit: '50mb'`, but the production image never
  ships that file. `Dockerfile:27-45` (runner stage) copies `public`, `prisma`, `prisma.config.ts`, `node_modules`,
  `.next`, `package.json` only, then runs `npm run start` (= `next start`). `next start` reads `next.config.*`
  from the working dir at start-up; with no file it uses defaults, so the action limit is 1 MB. (The build output
  `.next/required-server-files.json` does say 50mb, but `next start` does not read it; only the standalone
  `server.js` does.) Dev works because `npm run dev` runs from the full source tree.
- Second bug, client side: `handleSearch` (`FindMyPhotosModal.tsx:113-136`) has no try/catch. When the action
  rejects (413 here, or any throw such as the S3 `PutObjectCommand` at `actions.ts:466`, which is not caught), the
  `await` throws, `setStep` is never called, and the modal stays on `"searching"` forever.

## Files
- `Dockerfile` - runner stage: also copy `next.config.ts`.
- `src/app/share/[slug]/FindMyPhotosModal.tsx` - `handleSearch`: catch a rejected action, show an error, go back
  to the preview step.

## Steps
1. `Dockerfile`, runner stage, next to the other `COPY --from=builder` lines add:
   `COPY --from=builder /app/next.config.ts ./next.config.ts`
   (`next start` compiles the `.ts` config itself; `node_modules` with `next` is already copied.)
2. `FindMyPhotosModal.tsx` `handleSearch`: wrap the `await searchFaceInGallery(...)` call in try/catch. On catch:
   `setError(<message>)` and `setStep("preview")`, same as the existing `result.error` branch. For the message use
   an existing i18n string from `t.faceSearch` if one fits a generic failure (check `src/lib/i18n/locales/en.ts`);
   otherwise add one key (e.g. `searchFailed`: "Search failed. Please try again with a smaller photo.") to `en`,
   `gu` and `ja` locales, following how other `faceSearch` keys are typed.
3. Nothing else. Do not change the action, the body limit value, or the upload path.

## Do not touch
- `next.config.ts` values (50mb stays), `src/app/share/[slug]/actions.ts`, the face service, `docker-compose*.yml`.
- Do not rebuild or restart any `photohouse-*` container; DevOps deploys after merge.
- Payments, prod data, `.env*`, secrets, DNS, AWS/R2, the tunnel.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- `grep -n "next.config.ts" Dockerfile` shows the new runner-stage COPY.
- Optional, if time allows: `docker build --target runner -t ph8-check .` then
  `docker run --rm --entrypoint ls ph8-check /app/next.config.ts` prints the file; `docker rmi ph8-check` after.
- Release (DevOps): after deploy, a selfie > 1 MB on a share link with face search returns results or "no face";
  `docker logs photohouse-prod-app-1` shows no new `Body exceeded 1 MB limit`. Expect one harmless start-up
  warning: `"next start" does not work with "output: standalone"`.

## Done when
- The production image contains `next.config.ts`, so server actions accept up to 50 MB.
- If the search action fails for any reason, the modal shows an error and returns to the preview, never an endless
  spinner.
