# Review (Antigravity): 14. Share panel: "QR card" button opens a blank localhost page

- Branch: `fix/qr-card-button` (commit `e73223e`, brief `e1fed2c`, vs `origin/main` `ac74ea5` — clean merge tree)
- Issue: PH-16
- Reviewer: Reviewer (Antigravity)
- Verdict: **Looks good. Ship.**

## What this change does

Changes the "QR card" button on each link card in the Share event panel so it opens that link's edit drawer and scrolls to the QR card tools instead of opening `/api/preview/<id>` in a new tab. Replaces `req.url` with `process.env.NEXTAUTH_URL ?? req.url` as the redirect base in `/api/preview/[linkId]` (`/login` and `/share/<slug>`) and `/api/share-grant/[slug]` (`/share/<slug>`).

## What I checked

- **Scope:** Only the brief's 3 code files (`src/components/settings/SharedLinksSection.tsx`, `src/app/api/preview/[linkId]/route.ts`, `src/app/api/share-grant/[slug]/route.ts`) plus `.ai/tasks/14-qr-card-button.md`. Nothing on the do-not-touch list (`src/proxy.ts`, `qrCardActions.ts`, `qrCardGenerator.ts`, `QRCardPreview.tsx`, cookie options, `.env*`, tunnel, payments) was modified.
- **Drawer & scroll flow:** `LinkCard` passes `"qr"` via `onEdit(link, "qr")`; `openEdit` stores `focus` on `drawerState`; `CreateEditDrawer` renders the `qrSection` ref synchronously whenever `isEdit && editLink` and calls `scrollIntoView({ block: "start" })` in `useEffect`. `QRCardPreview`'s loading placeholder (`h-[127px] w-[200px]`) matches the scaled card dimensions, avoiding layout shift.
- **Redirects & callers:** Grepped `SharedLinksSection`, `/api/preview`, `/api/share-grant`, and `req.url`/`request.url` in `src/app/api/`. No other API route builds redirects from `req.url`. Both routes match the `force-signout` pattern; `docker-compose.prod.yml` enforces `NEXTAUTH_URL` is set and non-empty (`${NEXTAUTH_URL:?...}`). Paths are root-relative (`/login`, `/share/${slug}`), so no open redirect is introduced. Post-create `"Preview gallery experience →"` link remains unchanged and now redirects to `NEXTAUTH_URL`.
- **Auth & cookies:** `preview/[linkId]` still gates on `getServerSession` and `eventAccess(session.user.id)`. `share-grant/[slug]` still gates on `accessType === "NONE"` and expiry. Cookie flags are unchanged.
- **Lean:** Minimal diff, no new helpers or dead code.
- **Checks:**
  - `npx tsc --noEmit`: pass (exit 0)
  - `npm run lint`: 43 problems (19 errors, 24 warnings) — below baseline of 51 (19 errors, 32 warnings). No lint errors or warnings on any changed line (only pre-existing lines 25 and 28 in `src/app/api/share-grant/[slug]/route.ts`).
  - `npm run build`: pass (exit 0, `Route (app)` table present)
  - Merge check: `git merge-tree --write-tree origin/main HEAD` succeeded cleanly against `ac74ea5`.

## Verdict

Looks good. Ship.
Not checked: live DB/S3/production redirect and real PNG generation (no unit test runner configured; DevOps should open a live no-PIN share link and verify on `app.photohouse.co.in` after release). Note: `src/proxy.ts` still uses `request.url` as scoped out by the brief.
