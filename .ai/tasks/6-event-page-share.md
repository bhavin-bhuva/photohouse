# 6. Move shared links from Settings to the event page

- Branch: `feature/event-page-share`
- Builder: Codex · Final review and merge: Claude
- Source: issue PH-5 ("Share (sharable link) feature", Bhavin, screenshot of the event page header)
- Re-planned 2026-12-18 on `main` at `d4e376e` (PH-6 autosave and PH-8 merged). PH-7 is not merged; it only changes
  `OtpInput.tsx`, so the two can land in either order.
- Bhavin, 2026-12-18: shared links do **not** stay in Settings. This is a move, not a copy.

## Goal
Shared links can only be managed under Event settings -> Shared links, which is hard to find. Add a **Share event** button
next to **Upload photos** on the event page. It opens a right-side panel with the same shared-links list (copy,
create, edit, revoke, QR) that settings has today, and the Shared links section is removed from Settings.

## Context
- Event page header: `src/app/dashboard/events/[id]/page.tsx`. Desktop buttons at `:293-309` (`UploadModal`, then the
  settings gear `Link`). Mobile row 3 at `:351-369` (`UploadModal` flex-1, gear, `EventMoreMenu`).
- The whole feature already exists as one client component, `SharedLinksSection`
  (`src/components/settings/SharedLinksSection.tsx:936`). It has no dependency on the settings shell (no context).
  It calls existing server actions that already check ownership, and runs `router.refresh()` after a save or
  revoke, so the "N links" count in the event header updates without extra code.
- The settings page shows how to feed it (`src/app/dashboard/events/[id]/settings/page.tsx:81-89` for the link rows,
  `:95-98` studio profile, `:226-238` the props).
- The event page already has most of the props: `plan` (`page.tsx:98`), `groups` (`:62-66`; its select already
  matches `EventGroupWithCount`), `clusters` (`:69-80`, use `clusters.length` for `faceIndexingDone` and
  `peopleIndexed`), `faceIndexingEnabled` (`:239`), `event.name`. It is missing the link rows and the studio
  profile (`brandColor`, `studioName`).
- Create/edit opens `CreateEditDrawer` through a portal on `document.body` at `z-40` (backdrop) and `z-50` (panel)
  (`SharedLinksSection.tsx:552-563`). It closes itself on Escape with a bubble-phase window listener (`:432-437`).
  So the new panel must use the same z-levels and also portal to `document.body`: the create drawer mounts later
  in the DOM, so it stacks on top. A higher z on the new panel would hide the create drawer.
- History: the event page had its own `ShareModal` until commit `623a9ec` (June 2026), when sharing moved into
  settings. Its i18n keys are still there and must be reused, no new keys: `t.eventPage.shareButton`
  ("Share event"), `t.shareModal.title` ("Share event"), `t.common.close_aria` ("Close")
  (`src/lib/i18n/locales/en.ts:118,190,21`; `ja.ts`/`gu.ts` have them too). Client components get `t` from
  `useT()` (`@/lib/i18n`). Repo rule: no hardcoded UI text.
- Same pattern to copy for a button + portal panel: `UploadModal` (`src/app/dashboard/events/[id]/UploadModal.tsx`,
  mounted twice in the page, once per header, each with its own state).

- What in Settings depends on the section:
  - `settings/page.tsx`: `SECTIONS` (`:26`), `linksRaw` query (`:81-89`), `activeLinksCount` (`:143-145`), nav item
    (`:171`), the render block (`:225-239`), the fallback condition (`:321`).
  - `linksRaw` is **still needed** there: `firstLinkId` for the gallery preview (`:261`) and `linkCount` for Danger zone
    "revoke all links" (`:316`). Both only need `id`, newest first.
  - `SettingsShell.tsx:72-81` `SECTION_IDS` drives the Alt+1-8 shortcuts by position (`:149-157`).
  - `SettingsSidebar.tsx:7,24` icon import and map entry; `src/components/ui/icons.tsx:82` exports the icon, used only there.
  - `GalleryCustomisationSection.tsx:843,862` tells the user to create a link first; that is no longer on the same page.
- `scripts/e2e/share-flow.ts:128` creates its link in Settings and breaks without an update.
- `docs/sharing-galleries.html:91` already says to open an event and click "Share Event": correct again after this.

## Files
- `src/app/dashboard/events/[id]/ShareLinksPanel.tsx` (new) - client component: a Share trigger button and a
  portal side panel that renders `SharedLinksSection`.
- `src/app/dashboard/events/[id]/page.tsx` - fetch link rows and studio profile; mount the button in both headers.
- `src/components/settings/SharedLinksSection.tsx` - only the Escape effect of `CreateEditDrawer` (`:432-437`).
  Also drop its unused `eventPhotos` prop (`:959`): its only caller goes away. The file stays where it is.
- `src/app/dashboard/events/[id]/settings/page.tsx`, `settings/SettingsSidebar.tsx`,
  `src/components/settings/SettingsShell.tsx`, `src/components/ui/icons.tsx` - remove the section (step 6).
- `src/components/settings/GalleryCustomisationSection.tsx` - the two "create a link first" texts (step 7).
- `scripts/e2e/share-flow.ts`, `scripts/e2e/README.md` - create the link from the event page (step 8).
- No locale file changes (keys already exist).

## Steps
1. In `page.tsx`, add two queries to the existing `Promise.all` (`:44`):
   - `db.sharedLink.findMany` with the `where`, `orderBy`, `select` and `SharedLinkRow[]` cast now at
     `settings/page.tsx:81-89` (copy it before step 6 trims it).
   - `db.studioProfile.findUnique({ where: { userId: session.user.id }, select: { brandColor: true, studioName: true } })`.
2. Create `ShareLinksPanel.tsx` (`"use client"`). Props: everything `SharedLinksSection` takes (reuse its prop
   types, e.g. `React.ComponentProps<typeof SharedLinksSection>`) plus `triggerClassName` and `iconOnly?: boolean`.
   - Trigger: `<button>` with a share icon (the share SVG path already in `SharedLinksSection.tsx`, empty state) and
     the label `t.eventPage.shareButton`; `iconOnly` shows only the icon, with that text as `aria-label` and `title`.
   - Open: `createPortal(..., document.body)` with a backdrop `fixed inset-0 z-40 bg-black/40 backdrop-blur-sm`
     (click closes) and a panel `fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-white shadow-2xl
     dark:bg-neutral-950 sm:w-[480px]` with `role="dialog"`, `aria-modal="true"`, `aria-label={t.shareModal.title}`, a header
     row with `t.shareModal.title` + close (X) button with `aria-label={t.common.close_aria}` (copy the header markup of `CreateEditDrawer`, `:568-580`), and a
     scrollable body (`flex-1 overflow-y-auto p-6`) rendering `<SharedLinksSection {...props} />`.
   - Escape closes the panel: a window `keydown` listener added only while open, same as `UploadModal.tsx:651-658`.
     Focus the close button when the panel opens (`autoFocus`).
   - Render the portal only when `open` is true (no `document` during SSR).
   - In `SharedLinksSection.tsx:432-437` make the inner drawer win Escape: call `e.stopImmediatePropagation()` before
     `onClose()`, and pass `true` (capture) to both `addEventListener` and `removeEventListener`. Without this, one
     Escape closes both the drawer and the panel behind it.
3. Desktop header (`page.tsx:293-309`): put `<ShareLinksPanel ... />` between `UploadModal` and the gear, styled
   like the gear's bordered look but with text: `flex items-center gap-2 rounded-lg border border-neutral-300
   bg-white px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800
   dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800`.
4. Mobile header (`:351-369`): put `<ShareLinksPanel iconOnly ... />` right after `UploadModal`, sized like the gear
   (`h-[46px] w-[46px] shrink-0 rounded-xl border ...`).
5. Build the shared prop object once in `page.tsx` and spread it into both mounts. `studioName` falls back to
   `"PhotoHouse"` and `brandColor` to `"#1a1a1a"`, the same as settings (`settings/page.tsx:137`, `:235`).

6. Remove the section from Settings:
   - `settings/page.tsx`: delete the `SECTIONS` entry, nav item, render block, `section.id !== "shared-links"` line,
     `activeLinksCount`, and the `SharedLinksSection`/`SharedLinkRow` import. Trim the `linksRaw` query to
     `db.sharedLink.findMany({ where: { eventId }, orderBy: { createdAt: "desc" }, select: { id: true } })`, with no
     `any` cast. Keep `firstLinkId` and `linkCount` as they are.
   - `SettingsShell.tsx`: delete `"shared-links"` from `SECTION_IDS`; the shortcut range becomes 1-7 (`digit <= 7`
     and the comment).
   - `SettingsSidebar.tsx`: delete the `IconSharedLink` import and map entry; delete its export in `icons.tsx`.
7. `GalleryCustomisationSection.tsx:843` and `:862`: change both texts to "Use Share event on the event page to create a
   link, then preview the gallery here." (plain text like the rest of that file).
8. `scripts/e2e/share-flow.ts:128`: go to `eventUrl` instead of the settings URL, click
   `getByRole("button", { name: /share event/i }).first()`, then continue with "create new link" as now. Change the
   error at `:137` to "no share link in the share panel". `README.md:7`: "created from the event page".

## Do not touch
- The rest of `SharedLinksSection.tsx`, and `OtpInput.tsx` (PH-7). If the list looks broken inside a 480 px panel, stop
  and comment on the issue instead of restyling it.
- Danger zone "revoke all links" and the gallery preview button: both stay in Settings and must keep working.
- `shared-links/customise/actions.ts`: it serves Gallery customisation, not this section.
- The share-link server actions (`actions.ts`, `settings/actions.ts`, `qrCardActions.ts`), auth, the public
  `/share/[slug]` pages.
- Payments, prod data, `.env*`, secrets. No schema change.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- Dev stack (only if already running; do not start servers on 3000/3100): open an event, click Share:
  the panel lists the links; Copy copies `<origin>/share/<slug>`; "Create new link" opens the create drawer
  **on top of** the panel, and saving it adds the link to the list and bumps "N link(s)" in the header; revoke
  removes it. Close via X, backdrop and Escape;
  with the create drawer open, the first Escape closes only the drawer, the second closes the panel. Same on a ~375 px wide viewport with the icon button.
- Settings: no Shared links section or nav item on desktop or mobile; Alt+1 to Alt+7 jump to the right sections; with a
  link, "Preview gallery experience" opens and "revoke all links" is enabled; with none, the new hint shows.
- `grep -rnE '"shared-links"|IconSharedLink' src` returns nothing.
- The UI checks and `npm run e2e` need a dev stack that serves **this branch**. If there is none, say "not run" in the
  hand-off; do not report them as passed.

## Done when
- The event page shows a "Share event" button next to Upload photos (desktop: labelled; mobile: icon) that opens the shared
  links panel.
- Every action that was in Settings -> Shared links works from that panel, and the create/edit drawer stacks above it.
- Shared links is gone from Settings, and nothing else in Settings changed.

## Risks and skipped
- The panel becomes the only place to manage links, so a bug in it blocks sharing. Review create, edit and revoke there.
- Old bookmarks to `/settings#shared-links` open Settings at the top. No redirect added.
- Two extra light queries on every event page load (link rows, studio profile). Fine for now; lazy-loading on
  open is more code for little gain.
- `SharedLinksSection` has hardcoded English text already; the panel shows it as it is. Translating it is a separate task.
