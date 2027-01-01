# Review (Antigravity) — 18. Admin: Face Search sidebar tab and readable page

- Branch: `fix/admin-face-search-nav`
- Reviewed commit: `7fb961e` (base: `origin/main`)
- Issue: PH-21
- Method: `ponytail-review`

What this change does:
Adds a "Face search" tab (after Activity log) to the admin sidebar and adds matching sidebar and top-bar title translations in English, Gujarati and Japanese. It also removes the nested `<main>` / double padding on `/admin/face-search` and gives every element explicit house-style colors, card/input/button classes and table classes so text stays readable in both browser themes. No logic, queries, wording or global CSS changed.

## Checks run
- `npx tsc --noEmit`: passed (exit 0, no output)
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below the 51 baseline (19 errors, 32 warnings); zero errors or warnings in the 5 changed files
- `npm run build`: passed (exit 0); output contains `Route (app)` and `├ ƒ /admin/face-search`
- Diff scope: builder commit `7fb961e` touches only the 5 planned files (`Sidebar.tsx`, `face-search/page.tsx`, `locales/en.ts`, `locales/gu.ts`, `locales/ja.ts`). Brief commit `aed339e` adds `.ai/tasks/18-admin-face-search-nav.md`. Nothing on the never-touch list is modified.

## Should fix

1. **Missing-file warning text has very low contrast** (`src/app/admin/face-search/page.tsx:99`)
   - **What this is:** When you enter a filename that matches zero or multiple `READY` photos, the report prints `<p className="text-sm text-status-warning">{name} — {count ? ... : "No ready photo found"}</p>`.
   - **Problem:** `text-status-warning` resolves to `#C9A227` (`src/app/globals.css:131`). Directly on the light admin page background `#F7F7F6`, that is a **2.26:1** contrast ratio — less than half of WCAG AA's 4.5:1 minimum for normal 14px text. The builder followed the brief here, and their preview screenshot only rendered the `"Unknown share link."` path, so this warning line was never visually checked. No other admin page uses `text-status-warning` as text (only as a small dot in `storage/page.tsx:139`); admin warning text uses `text-amber-700` (e.g. `src/app/admin/settings/SettingsClient.tsx:190`, `src/app/admin/webhook/WebhookClient.tsx:323`).
   - **Fix:** Replace `text-status-warning` with `text-amber-700` (4.69:1 contrast on `#F7F7F6`, matches existing admin warning text) or `text-neutral-700` (9.67:1). One class change.
   - **If we skip it:** Missing or duplicate filename warnings render as washed-out gold on off-white and stay hard to read on the exact page Bhavin reported for low contrast.

## Verdict
Verdict: fix 1 first.

Not checked: Signed-in verification of the new branch on the shared dev stack (`:3000`, which still runs the old UI). The builder's screenshot (`dark.png`) only covered the `"Unknown share link."` state, not a report with missing-file warnings or a photo table.
