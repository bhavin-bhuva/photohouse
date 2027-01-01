# 18. Admin: Face Search sidebar tab and readable page

- Branch: `fix/admin-face-search-nav`
- Builder: Codex · Final review and merge: Claude
- Source: PH-21 (Bhavin: "no sidebar tab to go to face search; when I opened it manually the design seems broken")

## Goal
`/admin/face-search` (added in brief 17) has no link in the admin sidebar, the top bar says "Dashboard" on it, and
its text is almost invisible (light text on the light admin background). When done, the sidebar has a "Face search"
tab, the top bar shows "Face search", and the page looks like the other admin pages.

## Context
- Sidebar links: `src/app/admin/Sidebar.tsx:136-146` (`navItems`), icons are inline SVG functions above it
  (`IconWebhook` at `:108`). Labels come from `t.admin.nav` in `src/lib/i18n/locales/en.ts:528-538`
  (also `gu.ts:~525`, `ja.ts:~555`; `ja`/`gu` are typed `Translations`, so a new key must go in all three).
- Top bar title: `src/app/admin/TopBar.tsx:12` looks up `t.admin.pageTitles[pathname]`, falling back to Dashboard.
  Entries at `en.ts:542-552` (and the same block in `gu.ts`, `ja.ts`). No `/admin/face-search` entry = "Dashboard".
- Why the text vanishes: `body` colour is `var(--content-primary)` (`src/app/globals.css:147-150`), resolved at
  `<body>`. On a dark-theme browser that is a light colour, and `AdminShell`'s `data-theme="light"` div
  (`src/app/admin/AdminShell.tsx:19`) does not re-set `color`, so any admin element without its own text class
  inherits light text. Every other admin page sets explicit classes (`text-neutral-900`, `text-neutral-500`, ...);
  `src/app/admin/face-search/page.tsx` sets none. It also wraps itself in `<main className="p-6">` inside the
  shell's own `<main className="p-4 sm:p-6">` (`AdminShell.tsx:43`): nested `<main>` and double padding.
- House styles to copy (do not invent new ones):
  - Page header: `src/app/admin/storage/page.tsx` - `<div className="space-y-6">`, `h1` `text-lg font-semibold text-neutral-900`,
    subtitle `text-xs text-neutral-400 mt-0.5`.
  - Card: `rounded-xl border border-border bg-surface-card p-5`.
  - Input: `rounded-lg border border-neutral-300 px-3 py-1.5 text-base text-neutral-900 focus:border-brand-500 focus:outline-none sm:text-sm`
    (from `src/app/admin/settings`), full width.
  - Primary button: `rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700`.
  - Table: `src/app/admin/events/page.tsx:138-146` - wrapper `overflow-x-auto rounded-xl border border-border bg-surface-card shadow-sm`,
    `table min-w-full text-sm`, header row `border-b border-neutral-100 bg-neutral-50`,
    `th px-4 py-3 text-left text-xs font-semibold text-neutral-500`, body rows `border-t border-neutral-100`, `td px-4 py-3 text-neutral-700`.

## Files
- `src/app/admin/Sidebar.tsx` - one `IconFace` SVG function and one `navItems` entry after Activity log.
- `src/lib/i18n/locales/en.ts`, `gu.ts`, `ja.ts` - `admin.nav.faceSearch` and `admin.pageTitles["/admin/face-search"]`.
- `src/app/admin/face-search/page.tsx` - class names and the outer wrapper only.

Risk: low. Moving this page's existing English strings into i18n is skipped (out of scope, separate task if wanted).

## Steps
1. `Sidebar.tsx`: add `IconFace` (Heroicons 20 solid `face-smile`, same `h-4 w-4 shrink-0` / `fill="currentColor"` /
   `aria-hidden` pattern as the other icons). Add `{ href: "/admin/face-search", label: t.admin.nav.faceSearch, icon: <IconFace /> }`
   after the `/admin/activity` entry (it is a support/diagnosis tool, next to the activity log).
2. Locales: `nav.faceSearch` and `pageTitles["/admin/face-search"]` - en `"Face search"`, gu `"ફેસ સર્ચ"`, ja `"顔検索"`.
3. `face-search/page.tsx`, markup only:
   - Replace `<main className="space-y-6 p-6">` with `<div className="space-y-6">`.
   - Header: `h1` with the house class. No new text (CLAUDE.md: no hardcoded UI strings; the page's existing strings stay as they are).
   - Put the form in a card; labels `text-sm font-medium text-neutral-700` with `space-y-1`, inputs/textarea with the house
     input class plus `block w-full`, button with the house primary class.
   - Report: status/info `<p>`s `text-sm text-neutral-700`; the "may be another guest's scan" line `text-neutral-900`;
     missing-file lines `text-sm text-status-warning` (or `text-neutral-700` if that token does not render).
   - Table: house table classes above; the footnote `text-xs text-neutral-500`.
   - Keep every query, condition, text string, the `role="status"`, the eslint-disable on `<img>` and `referrerPolicy`
     exactly as they are. Only `className` values and the outer tag change.

## Do not touch
- Any logic in `face-search/page.tsx` (queries, scoring, `explainPhoto`, expiry/overlap rules), `src/lib/faceSearchDiagnosis.ts`,
  `src/lib/faceService.ts`, `AdminShell.tsx`, `TopBar.tsx`, `globals.css`.
- Do not "fix" the body colour globally in this task (it would change every page); note it in the PR if you want.
- Payments, prod data, `.env*`, secrets, AWS/R2.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- `git diff --stat` touches only the five files above.
- On the dev stack (:3000, do not start your own) as super admin, with the browser/OS in dark mode and in light mode:
  sidebar shows "Face search", it is highlighted on `/admin/face-search`, top bar says "Face search", heading, labels,
  inputs and the "Unknown share link." message are clearly readable. Attach a screenshot to the issue.

## Done when
- The admin sidebar has a "Face search" tab that opens `/admin/face-search` and shows as active there.
- The top bar on that page reads "Face search", not "Dashboard".
- All text on the page is readable in both browser themes and the page matches the look of Storage/Events.
