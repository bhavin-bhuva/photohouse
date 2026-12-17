# Review: 3. Admin sidebar clicks feel frozen for 1-3 seconds

## Summary of changes
- `src/app/admin/loading.tsx`:
  - Adds a client loading boundary for `/admin/*` using `useT()` from `@/lib/i18n` and the local `Bone` skeleton helper matching `src/app/dashboard/loading.tsx`.
  - Renders an accessible status container (`role="status"`, `aria-live="polite"`, `<span className="sr-only">{t.common.loading}</span>`) and decorative skeleton content (`aria-hidden="true"`) with a header placeholder and two card blocks that fit inside `AdminShell`'s `<main>`.
- `src/lib/i18n/locales/en.ts`, `ja.ts`, `gu.ts`:
  - Adds `common.loading` (`"Loading…"`, `"読み込み中…"`, `"લોડ થઈ રહ્યું છે…"`) to all three locale files.

## Verification results
- `npx tsc --noEmit`: passed (0 errors, exit code 0).
- `npm run lint`: 51 problems (19 errors, 32 warnings) — matches the `main` baseline; 0 findings in `src/app/admin/loading.tsx` and `src/lib/i18n/locales/{en,ja,gu}.ts`.
- `npm run build`: passed (exit code 0, output contains `Route (app)` with `/admin` and all `/admin/*` subroutes).
- `grep -n "loading:" src/lib/i18n/locales/{en,ja,gu}.ts`: confirmed `loading` exists in the `common` block of all three files.
- `git diff --stat origin/main...HEAD`: `.ai/tasks/3-admin-nav-loading.md`, `src/app/admin/loading.tsx`, `src/lib/i18n/locales/en.ts`, `src/lib/i18n/locales/gu.ts`, and `src/lib/i18n/locales/ja.ts` only (nothing outside the brief or on the never-touch list).

## Ponytail review
**What this change does:**
Adds `src/app/admin/loading.tsx` as the shared loading boundary for all `/admin/*` routes, plus the `common.loading` translation key in English, Japanese, and Gujarati for its screen-reader label. Because `AdminLayout` (`src/app/admin/layout.tsx`) wraps `{children}` in `AdminShell`, navigating between admin sidebar links can now prefetch down to the boundary and immediately update the sidebar highlight while showing the content-area skeleton.

**Looks good. Ship.**
Checked `src/app/admin/loading.tsx`, `src/app/admin/layout.tsx`, `src/app/admin/AdminShell.tsx`, `src/app/admin/Sidebar.tsx`, `src/app/dashboard/loading.tsx`, `src/app/layout.tsx`, `src/app/providers.tsx`, `src/app/globals.css` (`--surface-overlay` in `[data-theme="light"]`), and `src/lib/i18n/{index,provider}.ts` + `locales/{en,ja,gu}.ts`.

- **Not checked:** Live production-build navigation timing/visual skeleton transition in a browser (per `AGENTS.md`, servers on `3000`/`3100` are not started locally; DevOps verifies on `https://app.photohouse.co.in/admin` after release).
