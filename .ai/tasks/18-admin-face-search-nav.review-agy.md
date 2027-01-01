# Review (Antigravity) — 18. Admin: Face Search sidebar tab and readable page

- Branch: `fix/admin-face-search-nav`
- Reviewed commits: `7fb961e` (initial review), `61574db` (re-review; base: `origin/main`)
- Issue: PH-21
- Method: `ponytail-review`

What this change does:
Adds a "Face search" tab (after Activity log) to the admin sidebar and adds matching sidebar and top-bar title translations in English, Gujarati and Japanese. It also removes the nested `<main>` / double padding on `/admin/face-search`, applies house-style card/input/button/table classes and explicit text colors so text stays readable in both browser themes, and uses `text-amber-700` for missing/duplicate filename warnings (4.69:1 contrast on `#F7F7F6`). No logic, queries, wording or global CSS changed.

## Checks run (`61574db`)
- `npx tsc --noEmit`: passed (exit 0, no output)
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below the 51 baseline (19 errors, 32 warnings); zero errors or warnings in the 5 changed files
- `npm run build`: passed (exit 0); output contains `Route (app)` and `├ ƒ /admin/face-search`
- Diff scope: `origin/main...61574db` changes only the 5 planned source files (`src/app/admin/Sidebar.tsx`, `src/app/admin/face-search/page.tsx`, `src/lib/i18n/locales/en.ts`, `gu.ts`, `ja.ts`), the brief, and this review file. Nothing on the never-touch list is modified.

## Round 1 finding (resolved in `61574db`)
1. **Missing-file warning text has very low contrast** (`src/app/admin/face-search/page.tsx:99`): `text-status-warning` (`#C9A227`) on `#F7F7F6` was 2.26:1. Fixed in `61574db` by switching to `text-amber-700` (4.69:1, matching `SettingsClient.tsx:190` and `WebhookClient.tsx:323`). Verified visually in `warning-dark.png`.

## Verdict
Looks good. Ship.

Not checked: Signed-in verification of the branch on the shared dev stack (`:3000`, which still serves the old UI). Visual checks used the builder's synthetic Chromium previews (`dark.png`, `warning-dark.png`).
