# Review: 6. Move shared links from Settings to the event page

## Summary of changes
- `src/app/dashboard/events/[id]/ShareLinksPanel.tsx` (new): client component rendering the **Share event** button (labelled on desktop, icon-only on mobile) and a `createPortal(..., document.body)` right-side panel (`z-40` backdrop / `z-50` `sm:w-[480px]` panel) wrapping `SharedLinksSection` with Escape handling and close-button `autoFocus`.
- `src/app/dashboard/events/[id]/page.tsx`: fetches `linksRaw` (`SharedLinkRow[]`) and `studioProfile` (`brandColor`, `studioName`) in the existing `Promise.all` and mounts `ShareLinksPanel` next to `UploadModal` in both the desktop and mobile headers.
- `src/components/settings/SharedLinksSection.tsx`: updates `CreateEditDrawer`'s Escape listener to capture phase with `e.stopImmediatePropagation()` so the first Escape closes only the inner drawer, and drops the unused `eventPhotos` prop.
- `src/app/dashboard/events/[id]/settings/page.tsx`, `SettingsSidebar.tsx`, `src/components/settings/SettingsShell.tsx`, `src/components/ui/icons.tsx`: removes the `shared-links` section, nav item, `activeLinksCount`, `IconSharedLink` icon, and trims `linksRaw` to `{ id: true }` while keeping `firstLinkId` (gallery preview) and `linkCount` (Danger zone); shifts `Alt+1-7` shortcuts in `SettingsShell`.
- `src/components/settings/GalleryCustomisationSection.tsx`: updates both no-link preview hints to direct users to **Share event** on the event page.
- `scripts/e2e/share-flow.ts`, `scripts/e2e/README.md`: updates the E2E flow to create the public share link from the event page via **Share event**.

## Verification results
- `npx tsc --noEmit`: passed (exit code 0, 0 errors).
- `npm run lint`: 51 problems (19 errors, 32 warnings) — matches the `main` baseline; 0 findings in any modified or added files.
- `npm run build`: passed (exit code 0, `Route (app)` emitted including `/dashboard/events/[id]` and `/dashboard/events/[id]/settings`).
- `grep -rnE '"shared-links"|IconSharedLink' src`: 0 matches.
- `git diff origin/main...HEAD --stat`: `.ai/tasks/6-event-page-share.md` and the 10 files listed in the brief only; nothing on the never-touch list.

## Ponytail review
**What this change does:**
Moves shared-link management out of Event settings onto the event page by adding a **Share event** button next to **Upload photos** that opens `SharedLinksSection` inside a slide-over portal panel, and removes the old `shared-links` section and sidebar entry from Settings while keeping Gallery preview and Danger zone's "Revoke all links" working.

### Should fix

1. **Broken "Gallery customisation" link inside the create/edit link drawer** (`src/components/settings/SharedLinksSection.tsx:823-829`)
   - **What this is:** Inside `CreateEditDrawer`, the **Gallery** info box links to **Gallery customisation** so the photographer can jump to theme, welcome screen, and animation settings.
   - **Problem:** When the photographer opens **Share event** on `/dashboard/events/[id]`, opens **Create new link** (or **Edit**), and clicks **Gallery customisation**, the `onClick` handler calls `e.preventDefault()`, closes the drawer, and runs `document.getElementById("gallery")?.scrollIntoView(...)`. Because `SharedLinksSection` now lives on `/dashboard/events/[id]` instead of `/dashboard/events/[id]/settings`, `#gallery` does not exist in the DOM, so clicking the link closes the drawer and silently leaves the user in the share panel.
   - **Fix:** Replace `<a href="#gallery" onClick={...}>` with Next.js `<Link href={`/dashboard/events/${eventId}/settings#gallery`}>` (importing `Link` from `next/link`; `eventId` is already a prop on `CreateEditDrawer`).
   - **If we skip it:** Every click on "Gallery customisation" from the share drawer fails to navigate to settings.

**Verdict: fix 1 first.**

- **Not checked:** Interactive browser checks (desktop/mobile ~375 px layout, create/edit/revoke flows, nested Escape handling, Settings preview, and `npm run e2e`) because no dev stack is serving `feature/event-page-share` (per `AGENTS.md`, no local dev server was started).
