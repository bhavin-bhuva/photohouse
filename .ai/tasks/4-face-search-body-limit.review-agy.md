# Review: 4. Face search spins forever on the share page

## Summary of changes
- `Dockerfile`:
  - Adds `COPY --from=builder /app/next.config.ts ./next.config.ts` in the `runner` stage (line 37) so `next start` loads `experimental.serverActions.bodySizeLimit: '50mb'` instead of falling back to the 1 MB default.
- `src/app/share/[slug]/FindMyPhotosModal.tsx`:
  - Wraps `await searchFaceInGallery(slug, selfieFile)` in `handleSearch` (lines 118–125) with `try/catch`; on rejection, sets `error` to `fs.errorSearch` and returns `step` to `"preview"` instead of leaving the modal on `"searching"`.

## Verification results
- `npx tsc --noEmit`: passed (0 errors, exit code 0).
- `npm run lint`: 51 problems (19 errors, 32 warnings) — matches the `main` baseline; `npx eslint src/app/share/[slug]/FindMyPhotosModal.tsx` passed with 0 findings.
- `npm run build`: passed (exit code 0, output contains `Route (app)`).
- `grep -n "next.config.ts" Dockerfile`: confirmed line 37 (`COPY --from=builder /app/next.config.ts ./next.config.ts`).
- `git diff --stat origin/main...HEAD`: `.ai/tasks/4-face-search-body-limit.md`, `Dockerfile`, and `src/app/share/[slug]/FindMyPhotosModal.tsx` only (nothing outside the brief or on the never-touch list).

## Ponytail review
**What this change does:**
Copies `next.config.ts` into the production `runner` image so `next start` applies the configured 50 MB server action body limit for selfie uploads instead of rejecting requests over 1 MB. It also catches rejected calls to `searchFaceInGallery` in `FindMyPhotosModal.tsx`, displays the translated `fs.errorSearch` message, and returns the modal to the preview step so a failed search never leaves the spinner stuck.

**Looks good. Ship.**
Checked `Dockerfile`, `next.config.ts`, `package.json`, `docker-compose.prod.yml`, `src/app/share/[slug]/FindMyPhotosModal.tsx`, `src/app/share/[slug]/Gallery.tsx`, `src/app/share/[slug]/actions.ts`, `src/lib/i18n/locales/{en,gu,ja}.ts`, and Next.js config/action-handler loading (`node_modules/next/dist/server/config.js`, `node_modules/next/dist/build/next-config-ts/transpile-config.js`, `node_modules/next/dist/server/app-render/action-handler.js`).

- **Not checked:** Rebuilding the `runner` Docker image or testing a > 1 MB selfie on the live container (per `AGENTS.md` and the brief, Docker containers are not modified here; DevOps rebuilds and verifies at Release).
