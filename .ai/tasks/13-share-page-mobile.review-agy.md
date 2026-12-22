# Review (Antigravity): 13. Share page mobile layout and welcome screen

- Branch: `fix/share-page-mobile` (reviewed commit `02a1416` vs `origin/main` `759e718`)
- Issue: PH-15
- Reviewer: Reviewer (Antigravity)
- Verdict: **Fix 1 and 2 first.** (1st review)

## What this change does

Turns on `viewport-fit=cover` for `/share` pages so existing `env(safe-area-inset-*)` padding takes effect on iPhones, removes both mobile floating buttons over the photos, shows the labelled "Find my photos" button and toolbar "Select photos"/"View" buttons on phones with contrasting mobile outlines, adds top safe-area padding to the no-cover hero, and makes the welcome screen use `100dvh`, scroll vertically, respect safe areas, and use translated strings (`en`, `ja`, `gu`).

## Checks

- `npx tsc --noEmit`: pass (exit 0)
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below baseline of 51 (19 errors, 32 warnings); no errors or warnings in changed lines
- `npm run build`: pass (exit 0, `Route (app)` table present)
- Diff scope: matches brief's Files list only (`.ai/tasks/13-share-page-mobile.md`, `src/app/share/layout.tsx`, `src/app/share/[slug]/Gallery.tsx`, `src/app/share/[slug]/WelcomeScreen.tsx`, `src/components/gallery/GalleryHero.tsx`, `src/lib/i18n/locales/{en,gu,ja}.ts`); nothing on the never-touch list modified
- Screenshots checked: original `image.png`, Builder's before/after strips `dark.png` and `minimal.png`
- Chromium check (375×667): reproduced finding 1 (hero photo and scrim scroll out of view on long welcome messages)

## Findings

### Must fix

1. **Welcome hero photo and scrim scroll away on long messages** (`src/app/share/[slug]/WelcomeScreen.tsx:273-305`)
   - **What this is:** The welcome screen shows a full-screen background photo and dark gradient overlay behind the studio logo, welcome message, and "View your photos" button.
   - **Problem:** The outer `div` at line 273 is both the scroll container (`h-[100dvh] overflow-y-auto`) and the containing block (`fixed`) for the `absolute inset-0` hero `<img>` and scrim (lines 287–305). In CSS, `absolute` children inside a scrolling box are sized to the viewport and scroll with the content, so scrolling down moves the photo up and exposes raw `bg-black` behind the bottom of the message and the button. Reproduced in Chromium at 375×667: at `scrollTop: 37`, `hero.bottom` is `630` (37px solid black band; taller with a 400-character message and iPhone safe-area insets).
   - **Fix:** Keep the outer `fixed inset-x-0 top-0 h-[100dvh] z-50 overflow-hidden bg-black` container non-scrolling (with `themeBackground`, `opacity`, `transition`, and the hero `<img>` + scrim inside it), and wrap the foreground content in a scrolling inner layer: `<div className="relative z-10 h-full w-full overflow-y-auto overscroll-contain"><div className="flex min-h-full flex-col items-center justify-between px-6 pt-[calc(3rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))] sm:py-20">...</div></div>`.
   - **If we skip it:** Any gallery with a welcome hero photo and a long welcome message on a phone shows a solid black band cutting off the background photo behind the text and CTA as the customer scrolls.

### Should fix

2. **Selected-count badge blends into the toolbar button on dark theme with dark branding** (`src/app/share/[slug]/Gallery.tsx:1009`)
   - **What this is:** The badge showing how many photos are currently selected inside the "Select photos" toolbar button.
   - **Problem:** The deleted mobile FAB had a white background (`--g-text` on dark theme), so a near-black `brandColor` badge stood out clearly. Now the button uses `--theme-surface` (`#141414` on dark theme), so with a near-black studio `brandColor` (like the PH-15 screenshot), `g-accent-bg` blends into the dark button background.
   - **Fix:** Add `max-sm:inset-ring max-sm:inset-ring-current/60` to the badge `<span>` at `Gallery.tsx:1009` (matching the mobile CTA outline already added at line 1050) so desktop stays unchanged.
   - **If we skip it:** On mobile in the dark theme with a dark brand colour, the selected count loses its pill shape and contrast compared to the old FAB.

## Out-of-scope note (for Planner / Bhavin — do not touch in this PR)

- The brief states that `FindMyPhotosModal.tsx` already pads with `env(safe-area-inset-*)`, while also placing it under **Do not touch**. It actually has no `env(safe-area-inset-bottom)` padding (`src/app/share/[slug]/FindMyPhotosModal.tsx:171`, `py-5` = 20px < ~34px iPhone home indicator). With `viewportFit: "cover"` now enabled on `/share`, its bottom button can sit close to or behind the home bar on iPhone. Recommend a small follow-up card.
- In `dark.png`'s selection panel, the `Send selection` button also inherits the dark `brandColor` via `g-accent-bg` without a ring (pre-existing, untouched by this diff).

## Verdict

Verdict: fix 1 and 2 first.
Not checked: physical iPhone Safari safe-area insets and touch handling; live DB/S3 gallery rendering (checked isolated Chromium harness + Builder screenshots).
