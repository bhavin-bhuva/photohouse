# Review: 15. QR card customisation (PH-17)

- Reviewer: Antigravity (fresh review of `a55c487` against `origin/main` `80dd166`)
- Branch: `feature/qr-card-customisation`
- Brief: `.ai/tasks/15-qr-card-customisation.md`
- Diff: 16 files, +594 / -280 lines. Only brief files touched; nothing on the never-touch list.
- Migration SQL (`prisma/migrations/20261222181500_qr_card_style/migration.sql`): only `ALTER TABLE "SharedLink" ADD COLUMN` for the 5 approved columns, no foreign keys.

What this change does: installs Noto Latin and Gujarati fonts in both Docker runtime stages so server-rendered QR cards stop showing missing-glyph boxes, adds portrait/landscape orientation, background colour, uploaded background image (with blur, opacity, and S3 cleanup), updates the preview to share layout geometry with the download, and loads saved card message/PIN/style settings back into the edit drawer.

## Checks

- `npx prisma generate`: already present.
- `npx tsc --noEmit`: clean (`TSC_OK`).
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below baseline 51 (19 errors, 32 warnings).
- `npm run build`: exited 0, printed `Route (app)`.
- Targeted `npx tsx` checks (no Docker/live storage touched):
  - `parseQrCardStyle`: valid keys accepted; wrong owner, wrong event, and `..` rejected; invalid orientation/colour defaulted; `NaN`/`Infinity`/out-of-range blur and opacity clamped; `darkBackground` threshold verified (`#8b8b8b` true, `#8c8c8c` false).
  - `sharp` background rendering across opaque RGB PNG, RGBA PNG, translucent RGBA PNG, JPEG, WebP, grayscale PNG, and 16-bit PNG (exposed Must fix #1).
  - `generateA4Sheet` output dimensions (`2480x3508` for both orientations; 6 landscape / 9 portrait slots).
  - `sharp` PIN pill rendering (exposed Should fix #3).

## Findings

### Must fix

1. **JPEG, RGB PNG, WebP, and grayscale background images silently vanish in downloads** (`src/lib/qrCardGenerator.ts:164-174`)
   - **What this is:** Applies `bgBlur` and `bgOpacity` to an uploaded background image before compositing it onto the QR card or A4 sheet.
   - **Problem:** Chaining `image.ensureAlpha().linear([1, 1, 1, params.bgOpacity / 100], [0, 0, 0, 0])` fails in sharp with `Error: Band expansion using linear is unsupported` on every 3-channel image (JPEG, RGB PNG, WebP) and grayscale PNG, even at 100% opacity, because `linear` runs against the original channel count before `ensureAlpha` expands it. The surrounding `catch` swallows the error, so the downloaded card drops the image and falls back to the solid fill colour. (16-bit PNGs fail the same way.) Reproduced directly with sharp:
     - `opaqueRgb` (3ch PNG) -> throws `Band expansion using linear is unsupported`
     - `jpeg` (3ch JPEG) -> throws `Band expansion using linear is unsupported`
     - `webp` (3ch WebP) -> throws `Band expansion using linear is unsupported`
     - `gray` (grayscale PNG) -> throws `Band expansion using linear is unsupported`
     - `opaqueRgba` (4ch PNG) -> OK `[255, 0, 0, 127]`
     - `halfAlpha` (4ch PNG, alpha 0.5) -> OK `[255, 0, 0, 64]`
   - **Fix:** Materialise the 4-channel sRGB buffer first, then scale its alpha channel in place (same pattern as `src/lib/watermark.ts:110-112`):
     ```ts
     const { data, info } = await image
       .toColourspace("srgb")
       .ensureAlpha()
       .raw()
       .toBuffer({ resolveWithObject: true });
     const alphaScale = params.bgOpacity / 100;
     for (let i = 3; i < data.length; i += 4) {
       data[i] = Math.round(data[i] * alphaScale);
     }
     const input = await sharp(data, { raw: info }).png().toBuffer();
     ```
     Verified against all 7 formats above: `opaqueRgb`, `opaqueRgba`, `jpeg`, `webp`, `gray`, and `png16` produce alpha `127` at `bgOpacity: 50`; `halfAlpha` produces alpha `64` (matching browser CSS `opacity`).
   - **If we skip it:** Almost every real uploaded photo (all JPEGs and most WebPs/RGB PNGs) shows in the preview but disappears from the downloaded PNG card and A4 sheet.

2. **Invalid `qrCardBgS3Key` in `updateSharedLink` deletes the link's existing saved background** (`src/app/dashboard/events/[id]/settings/actions.ts:228,256`)
   - **What this is:** Saves the link's QR card style and removes the previous background file from S3 when it changes.
   - **Problem:** When a link already has a saved `qrCardBgS3Key` and a caller passes a non-null invalid key (wrong owner, wrong event, or containing `..`), `parseQrCardStyle` returns `style.bgS3Key = null`. Line 228 checks `data.qrCardBgS3Key === undefined ? undefined : style.bgS3Key`, so it clears `qrCardBgS3Key` in the database to `null`, and line 256 deletes the link's legitimate old S3 object. The brief says an invalid key must be ignored, not treated as a removal.
   - **Fix:** Only update or delete `qrCardBgS3Key` when `data.qrCardBgS3Key === null` (explicit remove) or `style.bgS3Key !== null` (valid key):
     ```ts
     const nextBgKey =
       data.qrCardBgS3Key === null || style.bgS3Key !== null
         ? style.bgS3Key
         : undefined;
     ```
     Pass `qrCardBgS3Key: nextBgKey` in `db.sharedLink.update`, and guard line 256 with `if (nextBgKey !== undefined && link.qrCardBgS3Key && link.qrCardBgS3Key !== nextBgKey)`.
   - **If we skip it:** A rejected key wipes out and permanently deletes a link's working background image instead of being ignored.

### Should fix

3. **PIN pill collapses the space between `PIN` and the digits in downloaded cards** (`src/lib/qrCardGenerator.ts:88`)
   - **What this is:** Draws the PIN badge in the SVG overlay for PNG card and A4 sheet downloads.
   - **Problem:** librsvg strips the trailing space inside `<tspan ...>PIN </tspan>`, so downloads render `PIN1234` with no gap (visible in the Builder's attached `test.png`, and reproduced in sharp directly). Even `&#160;` collapses in this librsvg build.
   - **Fix:** Remove the trailing space and put `dx="6"` on the digit `<tspan>`:
     `<tspan x="${portrait ? 319 : 80}" font-size="13" fill-opacity="0.8">PIN</tspan><tspan dx="6" font-family="'Noto Sans Mono', monospace" font-size="22" font-weight="700">${x(pin)}</tspan>`
     Verified visually with sharp: renders a clean gap between `PIN` and `1234`.
   - **If we skip it:** Every downloaded PIN card runs `PIN` into the digits (`PIN1234`), unlike the preview.

## Verdict

Verdict: fix 1, 2, and 3 first.

Not checked: Docker container rebuild (`fc-list | grep -ci noto`), applying the Prisma migration, browser save/reopen flow, live S3/R2 upload rejection and cleanup, and physical phone scanning (shared containers and live storage are off-limits during review).
