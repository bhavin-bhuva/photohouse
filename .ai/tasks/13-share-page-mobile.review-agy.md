# Review (Antigravity): 13. Share page mobile layout and welcome screen

- Branch: `fix/share-page-mobile` (commits `02a1416`, `dc72f9d`, `3be74f9`, `faa9ebb`, vs `origin/main` `ba2d7db` — mergeable)
- Issue: PH-15 · PR: #43
- Reviewer: Reviewer (Antigravity)
- Verdict: **Looks good. Ship.** (4th review — both round 3 findings resolved)

## What this change does

Turns on `viewport-fit=cover` for `/share` pages, removes mobile floating action buttons over the photos, displays labelled "Find my photos" and toolbar "Select photos" / "View" controls on mobile (with `max-sm:sr-only` on the "Select photos" label when groups are present), restores the `inset-0` height fallback on `WelcomeScreen`, keeps the welcome hero/background fixed while only content scrolls, adds `en`/`ja`/`gu` translations for welcome strings, and adds safe-area padding across the share layout (matched to `--g-bg`), welcome scroll wrapper, `GalleryHero`, `FindMyPhotosModal`, `ThemeSwitcher`, and preview badge (including right notch insets in landscape).

## Round 4 verification (`faa9ebb`)

1. **Resolved — Right safe-area inset for fixed controls in landscape** (`src/components/gallery/ThemeSwitcher.tsx:16`, `src/app/share/[slug]/preview/page.tsx:287`): Now use `right-[calc(1.5rem+env(safe-area-inset-right))]` and `right-[calc(1rem+env(safe-area-inset-right))]`, clearing the right notch zone in landscape (verified visually in `landscape-review.png`).
2. **Resolved — Landscape side gutters match gallery theme** (`src/app/share/layout.tsx:12`): Added `style={{ backgroundColor: "var(--g-bg)" }}`, inheriting `--g-bg` mirrored onto `document.body` by `GalleryRoot.tsx:86`. Verified visually in `landscape-review.png` for both dark and minimal galleries against opposite `body` backgrounds.

## Checks

- `npx tsc --noEmit`: pass (exit 0)
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below baseline of 51 (19 errors, 32 warnings); no errors or warnings in changed lines
- `npm run build`: pass (exit 0, `Route (app)` table present)
- Merge check: PR #43 `MERGEABLE` cleanly against `origin/main` (`ba2d7db`)
- Screenshots checked: `image.png`, `dark.png`, `minimal.png`, `welcome-scrolled.png`, `portrait.png`, `landscape.png`, `landscape-review.png`

## Verdict

Looks good. Ship.
Not checked: physical iPhone Safari safe-area insets and touch handling; live DB/S3 gallery rendering (checked isolated Chromium renders and Builder screenshots).
