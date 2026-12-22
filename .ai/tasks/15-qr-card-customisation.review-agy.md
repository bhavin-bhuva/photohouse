# Review: 15. QR card customisation (PH-17)

- Reviewer: Antigravity
- Branch: `feature/qr-card-customisation` (against `origin/main` `80dd166`)
- Brief: `.ai/tasks/15-qr-card-customisation.md`
- Diff: 16 files (+607 / -280 lines excluding review file). Only brief files touched; nothing on the never-touch list.
- Migration SQL (`prisma/migrations/20261222181500_qr_card_style/migration.sql`): only `ALTER TABLE "SharedLink" ADD COLUMN` for the 5 approved columns, no foreign keys.

What this change does: installs Noto Latin and Gujarati fonts in both Docker runtime stages so server-rendered QR cards stop showing missing-glyph boxes, adds portrait/landscape orientation, background colour, uploaded background image (with blur, opacity, and S3 cleanup), updates the preview to share layout geometry with the download, and loads saved card message/PIN/style settings back into the edit drawer.

## Round 1 (`a55c487`) — fixed in `edc387a`

1. **Must fix** — `src/lib/qrCardGenerator.ts:164-174`: `ensureAlpha().linear(...)` threw `Band expansion using linear is unsupported` on 3-channel (JPEG, RGB PNG, WebP), grayscale, and 16-bit PNGs, silently dropping backgrounds.
   - **Verified fixed in `edc387a`:** now materialises `.toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true })` and scales alpha in place (matching `src/lib/watermark.ts:110-112`). Re-tested all 7 formats through `generateQRCard` at `bgOpacity: 50` over `#000000`: `opaqueRgb`/`opaqueRgba`/`png16` -> `[128, 0, 0, 255]`, `jpeg` -> `[127, 0, 0, 255]`, `webp` -> `[128, 0, 1, 255]`, `gray` -> `[128, 128, 128, 255]`, `halfAlpha` -> `[64, 0, 0, 255]`.
2. **Must fix** — `src/app/dashboard/events/[id]/settings/actions.ts:228,256`: non-null invalid `qrCardBgS3Key` cleared the DB column and deleted the existing saved S3 background.
   - **Verified fixed in `edc387a`:** `const nextBgKey = data.qrCardBgS3Key === null ? null : style.bgS3Key ?? undefined;` leaves the column and S3 object untouched for both `undefined` and rejected non-null keys, deletes only on explicit `null` or replacement with a different valid key.
3. **Should fix** — `src/lib/qrCardGenerator.ts:88`: librsvg stripped the trailing space in `<tspan>PIN </tspan>`, rendering `PIN1234`.
   - **Verified fixed in `edc387a`:** switched to `dx="6"` on the digit `<tspan>`. Visually confirmed clean spacing in the attached `pin.png`.

## Checks (on `edc387a`)

- `npx prisma generate`: already present.
- `npx tsc --noEmit`: clean (`TSC_OK`).
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below baseline 51 (19 errors, 32 warnings).
- `npm run build`: exited 0, printed `Route (app)`.
- `npx tsx` verification: all 7 background image formats composited correctly with expected alpha; validator/layout/A4 checks passed in round 1 (unchanged in `edc387a`).

## Verdict

Looks good. Ship.

Not checked: Docker container rebuild (`fc-list | grep -ci noto`), applying the Prisma migration, browser save/reopen flow, live S3/R2 upload rejection and cleanup, and physical phone scanning (shared containers and live storage are off-limits during review).
