# Review (Antigravity): 13. Share page mobile layout and welcome screen

- Branch: `fix/share-page-mobile` (commits `02a1416`, `dc72f9d`, `3be74f9`, vs `origin/main` `ba2d7db` — mergeable)
- Issue: PH-15 · PR: #43
- Reviewer: Reviewer (Antigravity)
- Verdict: **Fix 1 and 2 first.** (3rd review — 2nd send-back by Reviewer)

## What this change does

Turns on `viewport-fit=cover` for `/share` pages, removes mobile floating action buttons over the photos, displays labelled "Find my photos" and toolbar "Select photos" / "View" controls on mobile (with `max-sm:sr-only` on the "Select photos" label when groups are present), restores the `inset-0` height fallback on `WelcomeScreen`, keeps the welcome hero/background fixed while only content scrolls, adds `en`/`ja`/`gu` translations for welcome strings, and adds safe-area padding across the share layout, welcome scroll wrapper, `GalleryHero`, `FindMyPhotosModal`, `ThemeSwitcher`, and preview badge.

## Round 3 verification (`3be74f9`)

- **Final reviewer item 1 resolved** (`src/app/share/[slug]/WelcomeScreen.tsx:273`): `fixed inset-0 h-[100dvh]` restores the fallback when `dvh` is unsupported.
- **Final reviewer item 2 resolved** (`src/app/share/[slug]/FindMyPhotosModal.tsx:171`): `pb-[env(safe-area-inset-bottom)]` clears the home bar on mobile (visible in `portrait.png`).
- **Final reviewer item 3 partial** (`src/app/share/layout.tsx:12`, `WelcomeScreen.tsx:308`): side insets added to page flow and welcome screen, but `ShareLayout`'s side padding sits outside `GalleryRoot` (see finding 2).
- **Final reviewer item 4 partial** (`src/components/gallery/ThemeSwitcher.tsx:16`, `src/app/share/[slug]/preview/page.tsx:287`): bottom insets added, but `right-6` / `right-4` ignore the right notch in landscape (see finding 1).
- **Optional grouped-gallery toolbar improvement** (`src/app/share/[slug]/Gallery.tsx:1007`): `max-sm:sr-only` when `groups.length > 0` looks clean in `portrait.png` and keeps the accessible name.
- **Note:** `Gallery.tsx:1186` (select-mode bottom bar) uses `max-w-3xl px-4`, giving 54px side clearance at 844px wide — clears the landscape notch naturally.

## Checks

- `npx tsc --noEmit`: pass (exit 0)
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below baseline of 51 (19 errors, 32 warnings); no errors or warnings in changed lines
- `npm run build`: pass (exit 0, `Route (app)` table present)
- Merge check: `git merge-tree --write-tree origin/main HEAD` clean; PR #43 `MERGEABLE`
- Screenshots checked: `portrait.png`, `landscape.png` (plus earlier `image.png`, `dark.png`, `minimal.png`, `welcome-scrolled.png`)

## Findings

### Must fix

1. **`ThemeSwitcher` and preview badge sit under the right notch in landscape** (`src/components/gallery/ThemeSwitcher.tsx:16`, `src/app/share/[slug]/preview/page.tsx:287`)
   - **What this is:** Both are `position: fixed` controls anchored to the bottom-right corner of the share page (and preview page).
   - **Problem:** They now include `env(safe-area-inset-bottom)`, but still use `right-6` (24px) and `right-4` (16px). Because `position: fixed` escapes `ShareLayout`'s `pr-[env(safe-area-inset-right)]` wrapper, both sit inside the ~44–47px right-hand notch / Dynamic Island zone in landscape (visible in `landscape.png` top-right and bottom-right).
   - **Fix:** Change `right-6` to `right-[calc(1.5rem+env(safe-area-inset-right))]` in `ThemeSwitcher.tsx:16`, and `right-4` to `right-[calc(1rem+env(safe-area-inset-right))]` in `preview/page.tsx:287`.
   - **If we skip it:** On a notched iPhone in landscape, the customer theme switcher button and preview badge sit under the notch.

### Should fix

2. **`ShareLayout` landscape side gutters use `body` background instead of the gallery theme** (`src/app/share/layout.tsx:12`)
   - **What this is:** The `pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]` wrapper around `{children}` in `ShareLayout`.
   - **Problem:** `ShareLayout` sits outside `GalleryRoot` (which sets `backgroundColor: 'var(--g-bg)'`). On a light gallery theme (e.g. `minimal`, `#FFFFFF`) viewed on a dark-mode iPhone (`body` has `--surface-page: #0A0A0A`) in landscape, both ~47px notch strips show black bars beside the white gallery (and vice versa).
   - **Fix:** Add `style={{ backgroundColor: "var(--g-bg)" }}` on the wrapper `<div>` in `ShareLayout` (`GalleryRoot.tsx:86` already mirrors `--g-bg` onto `document.body`, so it inherits down cleanly).
   - **If we skip it:** Mismatched black/white side bars appear in landscape whenever the gallery theme contrasts with the phone's OS dark/light mode.

## Verdict

Verdict: fix 1 and 2 first.
Not checked: physical iPhone Safari safe-area insets and touch handling; live DB/S3 gallery rendering (checked isolated Chromium renders and Builder screenshots).
