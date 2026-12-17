# 3. Admin sidebar clicks feel frozen for 1-3 seconds

- Branch: `fix/admin-nav-loading`
- Builder: Codex · Final review and merge: Claude
- Source: issue PH-4 ("slow speed loading", Bhavin, screenshot of /admin/webhook with RSC fetches of 0.8-1.7 s)

## Goal
Clicking an admin sidebar link shows a response at once (the sidebar highlight moves and a skeleton fills the
content area) instead of the old page staying put until the server answers. When this is done, every admin route
has a loading boundary, so Next.js can prefetch it.

## Context
- Every admin page is dynamic: root layout reads `cookies()` and sets `dynamic = "force-dynamic"`
  (`src/app/layout.tsx:4,83`). For a dynamic route, `<Link>` prefetch only fetches down to the nearest
  `loading.tsx`. `src/app/admin/` has **no** `loading.tsx`, so prefetch gets nothing useful: a click waits for the
  whole server render (proxy, then layout, then page) before anything changes on screen. That is the 1-3 s "frozen"
  feeling in the screenshot.
- The admin sidebar already uses `<Link>` (`src/app/admin/Sidebar.tsx:166`), and its active state comes from
  `usePathname()` (`:19-22`). With a loading boundary the navigation commits at once, so the highlight moves on click.
- The layout shell (sidebar and top bar) is in `src/app/admin/layout.tsx` -> `AdminShell.tsx`, and pages render
  inside `<main className="flex-1 overflow-y-auto p-4 sm:p-6">` (`AdminShell.tsx`). So `admin/loading.tsx`
  replaces only the content area; the sidebar stays.
- The dashboard already has this: `src/app/dashboard/loading.tsx` (the `Bone` skeleton pattern) and
  `src/app/dashboard/events/[id]/loading.tsx`. Copy the pattern; do not invent a new one.
- Measured on 2026-12-17: the server is not the main cost. A warm, logged-in RSC request on the local stack
  takes 30-45 ms (`/admin/webhook`, `/admin/plans`); `/login` on the production container answers in ~15 ms
  locally. The server and Cloudflare edge are both in Mumbai (`ap-mumbai-1`, `cf-ray ...-BOM`). The rest is the
  tunnel round trip (80-280 ms from the server itself) and the first hit on a route after a restart (lazy module load).
  No measurement exists of a logged-in production request.

## Files
- `src/app/admin/loading.tsx` (new): content-area skeleton for every admin route.
- `src/lib/i18n/locales/en.ts`, `ja.ts`, `gu.ts` - one new key `common.loading` (screen-reader label).

## Steps
1. Create `src/app/admin/loading.tsx` as a client component (`"use client"`, so it can use `useT()` from
   `@/lib/i18n` like `Sidebar.tsx` does, without an async fallback), copying the local `Bone` helper from
   `src/app/dashboard/loading.tsx:3-5`.
2. Render a generic admin page skeleton that fits inside `AdminShell`'s `<main>` (no full-page `min-h-screen`, no
   header, no sidebar): a title bar (`h-7 w-56`) with a subtitle (`h-4 w-80`), then two or three card blocks
   (`rounded-2xl bg-white ring-1 ring-neutral-200 p-5`, each with a few `Bone` lines). The admin shell is
   light-only (`data-theme="light"` in `AdminShell.tsx`), so no `dark:` classes are needed.
3. Make it accessible: the outer `<div role="status" aria-live="polite">` with
   `<span className="sr-only">{t.common.loading}</span>`; the bones are decorative (`aria-hidden="true"` on the
   skeleton wrapper). UI text is never hardcoded (repo `CLAUDE.md`, i18n).
4. Add `loading` to the `common` block of all three locales (`en.ts:10-21` and the same block in `ja.ts`, `gu.ts`):
   en `"Loading\u2026"`, ja `"読み込み中\u2026"`, gu `"લોડ થઈ રહ્યું છે\u2026"`. All three, or `tsc` fails.
5. Nothing else. Do not add per-route `loading.tsx` files: one at `admin/` covers every admin page.

## Do not touch
- `src/app/dashboard/**`: it already has loading boundaries. `dashboard/billing/page.tsx` calls
  `stripe.invoices.list` on every render (`:105-108`), which is likely why Billing is slow; that is payments, Bhavin's call.
- Auth and session code (`src/proxy.ts`, `src/lib/auth.ts`, `src/lib/admin.ts`, `src/lib/account-status.ts`): the
  per-request account checks are a security decision and cost only a few ms each against local Postgres.
- `next.config.ts`, Docker files, the Cloudflare tunnel, production containers.
- Payments (`src/app/api/stripe/`, `src/lib/stripe.ts`, billing, checkout), production data, `.env*`, secrets.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- `grep -n "loading:" src/lib/i18n/locales/{en,ja,gu}.ts` shows the new key in all three `common` blocks.
- Prefetch and loading states only run in a production build, so dev (`:3000`) will not show the effect. Do not
  start servers on 3000/3100. The real check is after release: DevOps opens https://app.photohouse.co.in/admin,
  clicks Webhook then Plans, and sees the highlight move and a skeleton at once (screenshot in the release comment).

## Done when
- `src/app/admin/loading.tsx` exists and fits inside the admin shell (sidebar visible
  while it shows).
- In production, an admin sidebar click changes the screen at once (highlight and skeleton), and the page content
  follows when the server answers.
- No file outside the Files list changed.
