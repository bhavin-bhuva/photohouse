# Review: 6. Move shared links from Settings to the event page

## Summary of changes
- `src/app/dashboard/events/[id]/ShareLinksPanel.tsx` (new): client component rendering the **Share event** button (labelled on desktop, icon-only on mobile) and a `createPortal(..., document.body)` right-side panel (`z-40` backdrop / `z-50` `sm:w-[480px]` panel) wrapping `SharedLinksSection`, capturing `Escape` on `document` with `e.stopPropagation()` so closing the panel does not clear photo selections or exit person view behind it, and focusing the close button (`autoFocus`).
- `src/app/dashboard/events/[id]/page.tsx`: fetches `linksRaw` (`SharedLinkRow[]`) and `studioProfile` (`brandColor`, `studioName`) in the existing `Promise.all` and mounts `ShareLinksPanel` next to `UploadModal` in both the desktop and mobile headers.
- `src/components/settings/SharedLinksSection.tsx`: updates `CreateEditDrawer`'s `Escape` listener to capture phase on `window` with `e.stopImmediatePropagation()` so the first `Escape` closes only the inner drawer, adds `role="dialog"`, `aria-modal="true"`, `aria-label={drawerTitle}`, close-button `autoFocus`, and `aria-label={t.common.close_aria}`, updates the **Gallery customisation** link to `<a href="/dashboard/events/${eventId}/settings#gallery">` (full navigation so `#gallery` exists after `loading.tsx` resolves), and drops the unused `eventPhotos` prop.
- `src/app/dashboard/events/[id]/settings/page.tsx`, `SettingsSidebar.tsx`, `src/components/settings/SettingsShell.tsx`, `src/components/ui/icons.tsx`: removes the `shared-links` section, nav item, `activeLinksCount`, `IconSharedLink` icon, and trims `linksRaw` to `{ id: true }` while keeping `firstLinkId` (gallery preview) and `linkCount` (Danger zone); shifts `Alt+1-7` shortcuts in `SettingsShell`.
- `src/components/settings/GalleryCustomisationSection.tsx`: updates both no-link preview hints to direct users to **Share event** on the event page.
- `scripts/e2e/share-flow.ts`, `scripts/e2e/README.md`: updates the E2E flow to create the public share link from the event page via **Share event**.

## Verification results (at `cd43fff`)
- `npx tsc --noEmit`: passed (exit code 0, 0 errors).
- `npm run lint`: 51 problems (19 errors, 32 warnings) — matches the `main` baseline; 0 findings in any modified or added files.
- `npm run build`: passed (exit code 0, `Route (app)` emitted including `/dashboard/events/[id]` and `/dashboard/events/[id]/settings`).
- `grep -rnE '"shared-links"|IconSharedLink' src`: 0 matches.
- `git diff origin/main...HEAD --stat`: `.ai/tasks/6-event-page-share.md`, `.ai/tasks/6-event-page-share.review-agy.md`, and the 10 files listed in the brief only; nothing on the never-touch list.

## Ponytail review
**What this change does:**
Moves shared-link management out of Event settings onto the event page by adding a **Share event** button next to **Upload photos** that opens `SharedLinksSection` inside a slide-over portal panel, and removes the old `shared-links` section and sidebar entry from Settings while keeping Gallery preview and Danger zone's "Revoke all links" working. All three final-review fixes in `cd43fff` (`a href` to `settings#gallery`, `document` capture `Escape` isolation on `ShareLinksPanel`, and accessible dialog role/focus on `CreateEditDrawer`) are verified.

**Looks good. Ship.**
Checked `ShareLinksPanel.tsx`, `src/app/dashboard/events/[id]/page.tsx`, `src/components/settings/SharedLinksSection.tsx`, `src/app/dashboard/events/[id]/PhotoGrid.tsx`, `src/app/dashboard/events/[id]/PeopleTab.tsx`, `src/app/dashboard/events/[id]/settings/page.tsx`, `SettingsSidebar.tsx`, `src/components/settings/SettingsShell.tsx`, `src/components/settings/GalleryCustomisationSection.tsx`, `src/components/settings/DangerZoneSection.tsx`, `src/components/ui/icons.tsx`, `src/app/dashboard/events/[id]/actions.ts`, `src/app/dashboard/events/[id]/settings/actions.ts`, `prisma/schema.prisma`, `src/lib/i18n/locales/{en,ja,gu}.ts`, `scripts/e2e/share-flow.ts`, and `scripts/e2e/README.md`.

- **Not checked:** Interactive browser checks (desktop/mobile ~375 px layout, create/edit/revoke flows, nested Escape handling, screen reader navigation, Settings preview, and `npm run e2e`) because no dev stack is serving `feature/event-page-share` (per `AGENTS.md`, no local dev server was started).
