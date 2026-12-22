# Review (Antigravity): 13. Share page mobile layout and welcome screen

- Branch: `fix/share-page-mobile` (initial commit `02a1416`, fixes `dc72f9d`, vs `origin/main` `759e718`)
- Issue: PH-15
- Reviewer: Reviewer (Antigravity)
- Verdict: **Looks good. Ship.** (2nd review — both round 1 findings resolved)

## What this change does

Turns on `viewport-fit=cover` for `/share` pages so existing `env(safe-area-inset-*)` padding takes effect on iPhones, removes both mobile floating buttons over the photos, shows the labelled "Find my photos" button and toolbar "Select photos"/"View" buttons on phones with contrasting mobile outlines (including on the selected-count badge), adds top safe-area padding to the no-cover hero, and makes the welcome screen use `100dvh`, scroll only its foreground content over a fixed background, respect safe areas, and use translated strings (`en`, `ja`, `gu`).

## Round 2 verification (`dc72f9d`)

1. **Resolved — Welcome hero photo and scrim stay fixed while scrolling** (`src/app/share/[slug]/WelcomeScreen.tsx:273-427`): The outer `fixed inset-x-0 top-0 h-[100dvh] z-50 overflow-hidden bg-black` container holds `themeBackground`, `opacity`, `transition`, and the `absolute inset-0` hero `<img>` + scrim. Foreground content now sits inside `overflow-y-auto overscroll-contain` with `flex min-h-full flex-col items-center justify-between`. Verified visually in `welcome-scrolled.png` (375×667 scrolled with 400-character message).
2. **Resolved — Selected-count badge contrast on dark branding** (`src/app/share/[slug]/Gallery.tsx:1009`): Added `max-sm:inset-ring max-sm:inset-ring-current/60` to match the mobile CTA outline at line 1050; desktop stays unchanged.

## Checks

- `npx tsc --noEmit`: pass (exit 0)
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below baseline of 51 (19 errors, 32 warnings); no errors or warnings in changed lines
- `npm run build`: pass (exit 0, `Route (app)` table present)
- Diff scope: matches brief's Files list only (`.ai/tasks/13-share-page-mobile.md`, `.ai/tasks/13-share-page-mobile.review-agy.md`, `src/app/share/layout.tsx`, `src/app/share/[slug]/Gallery.tsx`, `src/app/share/[slug]/WelcomeScreen.tsx`, `src/components/gallery/GalleryHero.tsx`, `src/lib/i18n/locales/{en,gu,ja}.ts`); nothing on the never-touch list modified
- Screenshots reviewed: original `image.png`, Builder's `dark.png`, `minimal.png`, and `welcome-scrolled.png`

## Out-of-scope notes (follow-up, not blocking this PR)

- `src/app/share/[slug]/FindMyPhotosModal.tsx:171` has no `env(safe-area-inset-bottom)` padding (`py-5` = 20px < ~34px iPhone home indicator). The brief placed it under **Do not touch**, so it was left unchanged; consider a small follow-up card.
- In `dark.png`'s selection bar, `Send selection` uses `g-accent-bg` without a ring on dark branding (pre-existing, untouched by this diff).

## Verdict

Looks good. Ship.
Not checked: physical iPhone Safari safe-area insets and touch handling; live DB/S3 gallery rendering (checked isolated Chromium renders and Builder screenshots).
