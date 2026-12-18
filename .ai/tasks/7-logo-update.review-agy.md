# Review: 7. Logo update

## Summary of changes
- Brand assets:
  - Added unedited SVGs `public/brand/logo-light.svg`, `public/brand/logo-dark.svg`, `public/brand/icon.svg`, `src/app/icon.svg`, and `docs/logo-dark.svg`.
  - Replaced `src/app/favicon.ico` and added `src/app/apple-icon.png`.
- App wordmark and theme switching:
  - Added `src/components/ui/Logo.tsx` (server-compatible, no client code) rendering both light and dark wordmark SVGs with `dark:hidden` and `hidden ... dark:block`.
  - Replaced plain-text `"PhotoHouse"` / `{t.app.name}` with `<Logo />` in `src/app/(auth)/layout.tsx`, `src/components/MobileNav.tsx` (mobile top bar and slide-out drawer), `src/app/dashboard/page.tsx` (desktop header), and `src/app/pricing/page.tsx` (header only).
- Dark-only and fallback icon marks:
  - `src/app/admin/Sidebar.tsx`: replaced camera icon box and `{t.app.name}` `<p>` with `/brand/logo-dark.svg` (`alt={t.app.name}`), keeping the panel label and mobile close button.
  - `src/app/share/[slug]/PasswordForm.tsx` and `src/app/share/[slug]/PinForm.tsx`: replaced the generic camera icon box with `/brand/icon.svg`, keeping `PinForm`'s studio `logoUrl` branch unchanged.
- Docs site:
  - Updated all 8 docs sidebar pages (`docs/billing.html`, `docs/events.html`, `docs/face-recognition.html`, `docs/getting-started.html`, `docs/photo-selection.html`, `docs/sharing-galleries.html`, `docs/uploading-photos.html`, `docs/watermarking.html`) and `docs/style.css` to render `logo-dark.svg` via `.sidebar-logo-img`.

## Verification results
- `npx tsc --noEmit`: passed (0 errors, exit code 0).
- `npm run lint`: 51 problems (19 errors, 32 warnings) — matches the `main` baseline; `npx eslint` on all 8 added/modified TSX files passed with 0 errors and 0 warnings.
- `rm -rf .next && npm run build`: passed (exit code 0, output contains `Route (app)` and lists static routes `/icon.svg` and `/apple-icon.png`).
- `grep -rn "t.app.name" src/app`: matches only `src/app/admin/Sidebar.tsx:134`.
- `grep -rlE "sidebar-logo-(mark|name)" docs`: no matches.
- `git diff origin/main -- src/app/pricing`: header `<Logo />` change on `src/app/pricing/page.tsx` only.
- `sha256sum` check against PH-9 attachments (`PhotoHouse.zip`, `favicon.ico`, `apple-icon.png`): all SVG, ICO, and PNG files match byte-for-byte.
- `git diff --stat origin/main...HEAD`: 25 files, all matching `.ai/tasks/7-logo-update.md` (nothing outside the brief or on the never-touch list).

## Ponytail review
**What this change does:**
Replaces the plain-text `"PhotoHouse"` headings, generic camera placeholders, and default Next.js favicon with the supplied PhotoHouse SVG wordmarks, amber house icon, and app icons across auth, dashboard, mobile navigation, pricing header, admin sidebar, share password/PIN fallbacks, and the 8 docs pages. Theme-aware surfaces swap between `logo-light.svg` and `logo-dark.svg` in CSS via `data-theme` (`dark:hidden` / `dark:block`), while dark-only sidebars use `logo-dark.svg` directly and studio branding/watermarks stay untouched.

**Looks good. Ship.**
Checked `.ai/tasks/7-logo-update.md`, `src/components/ui/Logo.tsx`, `src/app/layout.tsx`, `src/app/globals.css`, `src/lib/theme.ts`, `src/app/(auth)/layout.tsx`, `src/components/MobileNav.tsx`, `src/app/dashboard/page.tsx`, `src/app/admin/AdminShell.tsx`, `src/app/admin/Sidebar.tsx`, `src/app/pricing/page.tsx`, `src/app/share/[slug]/PasswordForm.tsx`, `src/app/share/[slug]/PinForm.tsx`, `docs/style.css`, `docs/index.html`, all 8 updated `docs/*.html` files, `Dockerfile`, compiled `.next/static/chunks/71112c95f7fbc4a8.css` (confirming `.dark\:block` follows `.hidden`), and binary/SVG checksums against the PH-9 attachments.

- **Not checked:** Live browser rendering, interactive theme toggle, and favicon reload against a running server (`AGENTS.md` forbids starting servers on 3000/3100 or touching running containers).
