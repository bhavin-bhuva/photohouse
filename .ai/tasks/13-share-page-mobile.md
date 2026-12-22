# 13. Share page: mobile layout and welcome screen

- Branch: `fix/share-page-mobile`
- Builder: Codex · Final review and merge: Claude
- Source: PH-15 (Bhavin, 2026-12-18, iPhone Safari screenshot of a shared "Diwali" gallery opened from WhatsApp)

## Goal
On a phone, the shared gallery's "Find my photos" button is hard to see and hard to tap, and the page and welcome screen
don't fit well around Safari's bars. When this is done, a phone user sees a labelled "Find my photos" button in the page
(not a floating icon), nothing important sits under Safari's toolbar or the home bar, and the welcome screen's button is
always visible and tappable.

## Context
Customer gallery: `src/app/share/[slug]/page.tsx` renders `GalleryHero` + `Gallery` inside `GalleryRoot`
(`page.tsx:303-353`); the photographer preview `src/app/share/[slug]/preview/page.tsx` renders the same `Gallery`
and `WelcomeScreen`, so both get the fix.

Why face search fails on mobile (from the screenshot and the code):
1. The in-page "Find my photos" button is desktop-only: `className="hidden ... sm:flex"` at `Gallery.tsx:1050`.
   Phones only get a floating icon button (FAB), `Gallery.tsx:1099-1115`.
2. That FAB is painted with `brandColor ?? "#2563eb"` (`Gallery.tsx:1105`). In the screenshot the studio colour is
   near-black on the dark theme, so the button almost disappears. It has no text, and its person-in-circle icon reads
   as a sad face at that size.
3. Both FABs (face search bottom-right, "Select photos" bottom-left, `Gallery.tsx:1117-1135`) float over the photos at
   `bottom: calc(16px + env(safe-area-inset-bottom))`. The app never sets `viewport-fit=cover` (no `viewport` export in
   `src/app/layout.tsx` or `src/app/share/layout.tsx`), so on iPhone `env(safe-area-inset-*)` is always 0 and the
   buttons sit in the zone where iOS Safari's floating toolbar takes over taps.

Welcome screen (`src/app/share/[slug]/WelcomeScreen.tsx`): a `fixed inset-0` column with `py-16`
(`WelcomeScreen.tsx:271`) and the CTA at the bottom (`:379-419`). On iPhone Safari the bottom of that column can sit
behind the toolbar, and with a long welcome message the CTA can be pushed off screen (`overflow-hidden`, no scroll).
Its two strings are hardcoded: "View your photos" (`:401`) and "Powered by PhotoHouse" (`:417`), which breaks the
repo's i18n rule.

The select-mode bottom bar (`Gallery.tsx:1218-1222`), the lightbox header (`:319`) and the sheets (`:1356`,
`FindMyPhotosModal.tsx`) already pad with `env(safe-area-inset-*)`; they start working once `viewport-fit=cover` is set.

## Files
- `src/app/share/layout.tsx` - add `export const viewport: Viewport = { viewportFit: "cover" }` (share pages only).
- `src/app/share/[slug]/Gallery.tsx` - show the in-page face-search button on mobile; remove the face-search FAB;
  replace the "Select photos" FAB with the toolbar button on mobile.
- `src/app/share/[slug]/WelcomeScreen.tsx` - fit the safe areas and the dynamic viewport; CTA always reachable; i18n.
- `src/components/gallery/GalleryHero.tsx` - top padding for the safe area (only matters with `viewport-fit=cover`).
- `src/lib/i18n/locales/en.ts`, `ja.ts`, `gu.ts` - two new welcome keys.

## Steps
1. **Viewport.** In `src/app/share/layout.tsx` add `import type { Viewport } from "next";` and
   `export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };`.
   Do not set `maximumScale`/`userScalable` (pinch-zoom must keep working).
2. **Face search in the page (mobile).** At `Gallery.tsx:1050` drop `hidden` so the button shows on all sizes: it is
   already `min-h-[48px]`, full width in the mobile column (`flex-col` at `:1046`), `g-accent-bg g-on-accent` (theme
   accent, so it stays visible on every theme). Add `justify-center` so the label is centred on mobile like
   "Download all". Keep it first in the row, above the downloads.
3. **Remove the face-search FAB** (`Gallery.tsx:1099-1115`). `setShowFaceSearch` stays used by the button from step 2.
   If `brandColor` becomes unused in `Gallery`, keep the prop (the lightbox at `:221/307` still uses it).
4. **Select photos on mobile.** Delete the floating "Select photos" FAB (`Gallery.tsx:1117-1135`) and show the existing
   toolbar Select / Done buttons on mobile: at `:1001` and `:1018` change `hidden sm:flex` to `flex`. On narrow
   screens the group pills already scroll (`:960-962`), so the toolbar fits. Keep the selected-count badge.
   Nothing else floats over the photos after this on mobile, apart from `ThemeSwitcher` (see Do not touch).
5. **Welcome screen fits the phone.** On the outer div at `WelcomeScreen.tsx:271`:
   - use `h-[100dvh]` (keep `fixed inset-x-0 top-0`) instead of relying on `inset-0`, and change `overflow-hidden` to
     `overflow-y-auto` so a long message scrolls instead of hiding the CTA;
   - replace `py-16 sm:py-20` with
     `pt-[calc(3rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))] sm:py-20`;
   - give the centre message block `my-8` so it never touches the logo or the CTA when the screen is short.
   Keep the background image and gradient overlay `absolute inset-0` so they still fill the screen.
6. **Welcome i18n.** Add to `welcome` (or the namespace the share pages already use for welcome text; create
   `welcomeScreen: { viewPhotos, poweredBy }` if none) in all three locale files: en "View your photos" /
   "Powered by PhotoHouse"; ja and gu translated. Use `useT()` in `WelcomeScreen` (client component already).
7. **Hero safe area.** In `GalleryHero.tsx:79` (no-cover header) change `pt-16` to
   `pt-[calc(4rem+env(safe-area-inset-top))]`, keep `sm:pt-24`. The cover-photo variant is bottom-aligned; no change.
8. Look at the result on a 390x844 viewport (Playwright or DevTools device mode, iPhone 14) for: welcome screen
   (with and without hero photo, long message), gallery in `dark` and `minimal` themes with a dark brand colour,
   select mode, the face-search modal. Run the `web-design-guidelines` skill on the changed files and fix only what
   it flags in these files (tap targets, contrast, focus).

## Do not touch
- The face-search flow itself (`FindMyPhotosModal.tsx`, `actions.ts`, the face service), downloads, auth/cookies,
  `page.tsx` data loading, themes (`themes.ts`, `gallery-theme.ts`).
- `ThemeSwitcher` (it is the photographer-preview theme picker, rendered by `page.tsx:352`; leave as is).
- Desktop layout: everything at `sm:` and above must look as it does today.
- The root `src/app/layout.tsx` (keep `viewport-fit=cover` scoped to share pages; the dashboard is not tested for it).
- Payments, Stripe, billing, production data, `.env*`, secrets: always.
- No new dependencies. No redesign of colours/fonts/themes beyond the steps above.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- 390x844 screenshots (before/after) of: welcome screen, gallery top (hero + toolbar + buttons), select mode. Attach
  them to the PR.
- On mobile width: "Find my photos" is a labelled full-width button above "Download all" and opens the selfie modal;
  no floating buttons over the photos; tapping "Select photos" in the toolbar enters select mode and the bottom bar's
  submit button sits above the home indicator.
- Welcome screen with a 400-character message at 375x667: the CTA is reachable (visible or by scrolling) and works.
- Desktop (1280 wide): gallery and welcome screen unchanged.
- `ja` and `gu` locales type-check (new keys present in all three files).

## Done when
- On an iPhone, a shared gallery with face search on shows a clearly visible, labelled "Find my photos" button that
  works on the first tap, whatever the studio's brand colour.
- No controls on the share page or welcome screen sit under Safari's toolbar or the home indicator.
- The welcome screen's "View your photos" button is always reachable, and its text is translated.
- Desktop looks the same as before.
