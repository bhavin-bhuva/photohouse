# 4. Share button on the event page

- Branch: `feature/event-page-share`
- Builder: Codex · Final review and merge: Claude
- Source: issue PH-5 ("Share (sharable link) feature", Bhavin, screenshot of the event page header)

## Goal
Shared links can only be managed under Event settings -> Shared links, which is hard to find. Add a **Share** button
next to **Upload photos** on the event page. It opens a right-side panel with the same shared-links list (copy,
create, edit, revoke, QR) that settings has. Settings keeps its section unchanged.

## Context
- Event page header: `src/app/dashboard/events/[id]/page.tsx`. Desktop buttons at `:293-309` (`UploadModal`, then the
  settings gear `Link`). Mobile row 3 at `:351-369` (`UploadModal` flex-1, gear, `EventMoreMenu`).
- The whole feature already exists as one client component, `SharedLinksSection`
  (`src/components/settings/SharedLinksSection.tsx:936`). It has no dependency on the settings shell (no context).
  It calls existing server actions that already check ownership, and runs `router.refresh()` after a save or
  revoke, so the "N links" count in the event header updates without extra code.
- The settings page shows how to feed it (`src/app/dashboard/events/[id]/settings/page.tsx:83-91` for the link rows,
  `:96-99` studio profile, `:226-238` the props).
- The event page already has most of the props: `plan` (`page.tsx:97`), `groups` (`:62-66`; its select already
  matches `EventGroupWithCount`), `clusters` (`:69-80`, use `clusters.length` for `faceIndexingDone` and
  `peopleIndexed`), `faceIndexingEnabled` (`:238`), `event.name`. It is missing the link rows and the studio
  profile (`brandColor`, `studioName`).
- Create/edit opens `CreateEditDrawer` through a portal on `document.body` at `z-40` (backdrop) and `z-50` (panel)
  (`SharedLinksSection.tsx:552-563`). It also closes itself on Escape with a window listener (`:432-436`).
  So the new panel must use the same z-levels and also portal to `document.body`: the create drawer mounts later
  in the DOM, so it stacks on top. A higher z on the new panel would hide the create drawer.
- History: the event page had its own `ShareModal` until commit `623a9ec` (June 2026), when sharing moved into
  settings. Its i18n keys are still there and must be reused, no new keys: `t.eventPage.shareButton`
  ("Share event"), `t.shareModal.title` ("Share event"), `t.common.close_aria` ("Close")
  (`src/lib/i18n/locales/en.ts:118,190,21`; `ja.ts`/`gu.ts` have them too). Client components get `t` from
  `useT()` (`@/lib/i18n`). Repo rule: no hardcoded UI text.
- Same pattern to copy for a button + portal panel: `UploadModal` (`src/app/dashboard/events/[id]/UploadModal.tsx`,
  mounted twice in the page, once per header, each with its own state).

## Files
- `src/app/dashboard/events/[id]/ShareLinksPanel.tsx` (new) - client component: a Share trigger button and a
  portal side panel that renders `SharedLinksSection`.
- `src/app/dashboard/events/[id]/page.tsx` - fetch link rows and studio profile; mount the button in both headers.
- No locale file changes (keys already exist).

## Steps
1. In `page.tsx`, add two queries to the existing `Promise.all` (`:43`):
   - `db.sharedLink.findMany` with the same `where`, `orderBy` and `select` as `settings/page.tsx:83-91`
     (cast to `SharedLinkRow[]` like settings does).
   - `db.studioProfile.findUnique({ where: { userId: session.user.id }, select: { brandColor: true, studioName: true } })`.
2. Create `ShareLinksPanel.tsx` (`"use client"`). Props: everything `SharedLinksSection` takes (reuse its prop
   types; `eventPhotos` is not needed, it is unused there) plus `triggerClassName` and `iconOnly?: boolean`.
   - Trigger: `<button>` with a share icon (the share SVG path already in `SharedLinksSection.tsx`, empty state) and
     the label `t.eventPage.shareButton`; `iconOnly` shows only the icon, with that text as `aria-label` and `title`.
   - Open: `createPortal(..., document.body)` with a backdrop `fixed inset-0 z-40 bg-black/40 backdrop-blur-sm`
     (click closes) and a panel `fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-white shadow-2xl
     dark:bg-neutral-950 sm:w-[480px]` with `role="dialog"`, `aria-modal="true"`, `aria-label={t.shareModal.title}`, a header
     row with `t.shareModal.title` + close (X) button with `aria-label={t.common.close_aria}` (copy the header markup of `CreateEditDrawer`, `:568-580`), and a
     scrollable body (`flex-1 overflow-y-auto p-6`) rendering `<SharedLinksSection {...props} />`.
   - Do not add an Escape handler on the outer panel: the inner create/edit drawer already closes on Escape, and a
     second window listener would close both panels with one key press.
3. Desktop header (`page.tsx:293-309`): put `<ShareLinksPanel ... />` between `UploadModal` and the gear, styled
   like the gear's bordered look but with text: `flex items-center gap-2 rounded-lg border border-neutral-300
   bg-white px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800
   dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800`.
4. Mobile header (`:351-369`): put `<ShareLinksPanel iconOnly ... />` right after `UploadModal`, sized like the gear
   (`h-[46px] w-[46px] shrink-0 rounded-xl border ...`).
5. Build the shared prop object once in `page.tsx` and spread it into both mounts. `studioName` falls back to
   `"PhotoHouse"` and `brandColor` to `"#1a1a1a"`, the same as settings (`settings/page.tsx:143`, `:233`).

## Do not touch
- `src/components/settings/SharedLinksSection.tsx` and the settings page: reuse as they are. If the list looks
  broken inside a 480 px panel, stop and comment on the issue instead of restyling the shared component.
- The share-link server actions (`actions.ts`, `settings/actions.ts`, `qrCardActions.ts`), auth, the public
  `/share/[slug]` pages.
- Payments, prod data, `.env*`, secrets. No schema change.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- Dev stack (only if already running; do not start servers on 3000/3100): open an event, click Share:
  the panel lists the links; Copy copies `<origin>/share/<slug>`; "Create new link" opens the create drawer
  **on top of** the panel, and saving it adds the link to the list and bumps "N link(s)" in the header; revoke
  removes it. Close via X and backdrop. Same on a ~375 px wide viewport with the icon button.
- Settings -> Shared links still works as before.

## Done when
- The event page shows a "Share event" button next to Upload photos (desktop: labelled; mobile: icon) that opens the shared
  links panel.
- Every action available in Settings -> Shared links works from that panel, and the create/edit drawer stacks above it.

## Risks and skipped
- Two extra light queries on every event page load (link rows, studio profile). Fine for now; lazy-loading on
  open is more code for little gain.
- No Escape-to-close on the outer panel (see step 2). X and backdrop close it.
- Escape inside the create drawer closes only that drawer; clicking the create drawer's backdrop closes only it too.
