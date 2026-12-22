# 15. QR card: fix the boxes in downloads, add orientation and background

- Branch: `feature/qr-card-customisation`
- Builder: Codex · Final review and merge: Claude
- Source: PH-17 (Bhavin, 2026-12-22, screenshot of the QR card section in the edit drawer)

## Goal
Every downloaded QR card (PNG card and A4 sheet) shows its text, not empty boxes. Photographers can also choose, for each
link, a portrait or landscape card and a background: a colour, or one of the event's photos with blur and opacity
settings. The choice is saved with the link, and the drawer preview matches the download.

## Needs approval
No existing data is deleted or changed. The new columns all have defaults or are null, so existing links keep the card they have today.
- **Database schema + migration** `prisma/migrations/<timestamp>_qr_card_style/migration.sql`: 5 new columns on `SharedLink`:
  `qrCardOrientation TEXT NOT NULL DEFAULT 'landscape'`, `qrCardBgColor TEXT NULL`, `qrCardBgPhotoId TEXT NULL`
  (foreign key to `Photo.id`, `ON DELETE SET NULL`), `qrCardBgBlur INTEGER NOT NULL DEFAULT 0`,
  `qrCardBgOpacity INTEGER NOT NULL DEFAULT 100`. Plus the back-relation on `Photo` in `prisma/schema.prisma`.
- No payment code.

## Context
**Why the downloads show boxes.** The drawer preview is HTML, so the browser draws the text (it looks fine in the
screenshot). The downloads are drawn on the server: `src/lib/qrCardGenerator.ts:88-130` builds an SVG with `<text>`
elements, and sharp/librsvg turns it into pixels. It needs fontconfig and at least one font file for that. Both images
are `node:20-alpine` (`Dockerfile:8,27`) and neither installs any fonts. So every glyph is drawn as a "missing glyph" box.
This hits every text line on the card and the A4 sheet. "Download QR only" has no text, which is why it looks fine.
`src/lib/watermark.ts` has the same text-in-SVG path, so text watermarks get fixed by the same change.

**How the card works today.**
- `src/lib/qrCardGenerator.ts`: one hard-coded landscape layout, 1004×638 (`:10-11`), on a white base (`:137-144`). The
  text sits on the left, a divider is at x=580, the QR goes at `top:159,left:624` (`:192`), with a brand-colour strip at
  the bottom. `generateA4Sheet` (`:199-236`) tiles 2×3 cards.
- `src/app/dashboard/events/[id]/qrCardActions.ts`: the server actions. They check access with `eventAccess` (`:19`),
  build params (`:40-56`), upload to `qr-cards/…` and return base64. The A4 action passes 6 copies (`:103`).
- `src/components/QRCardPreview.tsx`: a 300×191 HTML mock-up of the same card. The left panel is hard-coded white (`:96`).
- `src/components/settings/SharedLinksSection.tsx`: the drawer's QR section is at `:839-905` (edit mode only), and
  `handleQrDownload` is at `:543-556`. The preview is scaled into a fixed 200×127 box (`:849-850`).
  `formFromLink` (`:100-117`) **ignores the saved card message and showPinOnCard**: it always resets to the defaults,
  because `SharedLinkRow` (`:40-50`) and the event page query
  (`src/app/dashboard/events/[id]/page.tsx:100-108`) never load them. The new style fields need that same load path,
  so fix the message bug here too.
- Saving goes through `updateSharedLink` in `src/app/dashboard/events/[id]/settings/actions.ts:140-230`
  (`UpdateSharedLinkData`).
- Photo picker to copy: the welcome hero picker in `src/components/settings/GalleryCustomisationSection.tsx:618-660`
  ("None" tile + `eventPhotos.slice(0, 11)` thumbnails). The event page already has signed thumbnail URLs in
  `photosWithUrls` (`page.tsx:123-131`).
- Each photo has derived JPEGs: `previewKeyFor(s3Key)` (1920 px) in `src/lib/storage-keys.ts:24`. Use that for the
  background, never the original.

## Files
- `Dockerfile`: install fonts in the `dev` and `runner` stages.
- `prisma/schema.prisma` + new migration: the 5 `SharedLink` columns and the `Photo` back-relation.
- `src/lib/qrCardGenerator.ts`: orientation, background colour/photo/blur/opacity, portrait layout, and an A4 grid per orientation.
- `src/app/dashboard/events/[id]/qrCardActions.ts`: accept the style options, validate them, and load the background photo.
- `src/app/dashboard/events/[id]/settings/actions.ts`: save the style fields in `updateSharedLink`.
- `src/app/dashboard/events/[id]/page.tsx`: select the saved card fields and pass `eventPhotos` to the share panel.
- `src/components/settings/SharedLinksSection.tsx`: the controls, the form state, loading saved values, passing them to the preview and the downloads.
- `src/components/QRCardPreview.tsx`: orientation and background in the preview.
- `src/lib/i18n/locales/en.ts`, `ja.ts`, `gu.ts`: labels for the new controls.

## Steps
1. **Fonts (the bug).** In `Dockerfile`, in both the `dev` and the `runner` stage, before `USER`/`CMD`:
   `RUN apk add --no-cache fontconfig font-noto font-noto-gujarati`. In the SVG `font-family` lists in
   `qrCardGenerator.ts`, put `'Noto Sans'` / `'Noto Serif'` / `'Noto Sans Mono'` first, keeping the generic fallback
   (`sans-serif`, `serif`, `monospace`). Check in the rebuilt container with `fc-list | grep -ci noto` (> 0); if
   `Noto Sans Mono` is not in `font-noto`, use `monospace` only.
2. **Schema.** Add to `SharedLink`, next to the `// QR Card` block (`schema.prisma:302-305`):
   `qrCardOrientation String @default("landscape")` (values: landscape | portrait), `qrCardBgColor String?`
   (`#rrggbb`, null = white), `qrCardBgPhotoId String?` + `qrCardBgPhoto Photo? @relation("QrCardBg", fields: [qrCardBgPhotoId], references: [id], onDelete: SetNull)`,
   `qrCardBgBlur Int @default(0)` (0-20), `qrCardBgOpacity Int @default(100)` (10-100). On `Photo`:
   `qrCardBgSharedLinks SharedLink[] @relation("QrCardBg")`. Generate the migration with
   `docker compose exec -T app npx prisma migrate dev --name qr_card_style`. Read the SQL: it must only `ADD COLUMN` /
   add the FK. No other statements.
3. **Generator** (`qrCardGenerator.ts`). Add to `QRCardParams`: `orientation: "landscape" | "portrait"`,
   `bgColor?: string`, `bgImage?: Buffer`, `bgBlur: number`, `bgOpacity: number`.
   - Size: landscape 1004×638 (as now), portrait 638×1004 (the same business card, standing up).
   - Background: the base canvas is `bgColor ?? white`. When `bgImage` is set: `sharp(bgImage).resize(W, H, { fit: "cover" })`,
     then `.blur(bgBlur)` only when `bgBlur > 0` (sharp's sigma; 0 = sharp), then
     `.ensureAlpha(bgOpacity / 100)` (the JPEG has no alpha, so this sets it), and composite it first, before the strip and text.
   - Text colour: pick dark text (as now) or white text from the background colour's luminance
     (`0.299r+0.587g+0.114b < 140`, so white text on dark). With a photo, use the colour under it (white if none).
     The photographer controls contrast with the opacity.
   - The QR always keeps its own white quiet zone (`generateQRCode` already draws it on white), so it stays scannable on any background.
   - Portrait layout, centred (`text-anchor="middle"`, x = W/2): logo (centred) at the top, then studio name, event
     title, message and PIN pill, then the 320 px QR centred horizontally in the lower half (top ≈ H − 320 − 150), then
     "Scan to view your photos" under it, the footer, and the brand strip. No divider in portrait. Landscape stays exactly as it is.
   - A4 (`generateA4Sheet`): grid from `cards[0].orientation`: landscape 2 cols × 3 rows (as now), portrait 3 cols × 3
     rows (3×638+2×8 = 1930 ≤ 2480; 3×1004+2×8 = 3028 ≤ 3508). Keep `slots = min(cards.length, cols*rows)`.
4. **Actions** (`qrCardActions.ts`). Widen the `opts` of `generateQRCardForDownload` and `generateA4SheetForDownload` to
   `{ showPin, customMessage, orientation, bgColor, bgPhotoId, bgBlur, bgOpacity }` (the unsaved values in the drawer,
   the same way `customMessage` works today). Validate at this boundary: orientation must be one of the 2 values (else
   landscape), bgColor must match `/^#[0-9a-f]{6}$/i` (else null), and clamp blur to 0-20 and opacity to 10-100.
   Load the background photo only with
   `db.photo.findFirst({ where: { id: bgPhotoId, eventId: <the link's event id>, status: "READY" }, select: { s3Key: true } })`,
   so a photographer can never pull a photo from another event. Get `previewKeyFor(s3Key)` from S3 (copy the
   `GetObjectCommand` + `streamToBuffer` pattern from `qrCardGenerator.ts:164-183`). If that fails, render with no image
   (same as a failed logo). Add `id: true` to `event` in `fetchLinkCardData` for the check. A4 passes
   `Array(9).fill(params)`.
5. **Save** (`settings/actions.ts`). Add the 5 fields to `UpdateSharedLinkData`, run the same validation as step 4
   (pull it into one small function in `qrCardActions.ts`, or a non-"use server" helper used by both), and write them in
   `updateSharedLink`. For `qrCardBgPhotoId`, save it only if the photo belongs to the link's event (same `findFirst`),
   else null.
6. **Load saved values.** `page.tsx` sharedLink select: add `showPinOnCard, customCardMessage` and the 5 new fields, and
   add them to `SharedLinkRow`. `formFromLink`: fill `showPinOnCard`, `cardMessage` (saved message, else the default)
   and the style fields from the row. Add `eventPhotos: photosWithUrls.slice(0, 11).map(p => ({ id: p.id, thumbnailUrl: p.thumbnailUrl }))`
   to `shareProps`, and the prop to `SharedLinksSection`.
7. **Drawer controls** (QR section, under "Card message"): orientation as 2 buttons (Landscape / Portrait); background
   colour as `<input type="color">` with a "White" reset; background photo as the hero-picker grid (None + up to 11
   thumbnails, copy its markup). Show the Blur slider (0-20) and the Opacity slider (10-100 %) only when a photo is
   chosen. Pass all of them into `handleQrDownload`'s `opts` and into the `UpdateSharedLinkData` in the save path (`:502-520`).
   Every label goes in `en.ts`, `ja.ts` and `gu.ts` (under `shareModal`), read with `t.…`; no new hard-coded text.
8. **Preview** (`QRCardPreview.tsx`): add `orientation`, `bgColor`, `bgImageUrl` (the selected thumbnail), `bgBlur`,
   `bgOpacity`. Portrait = 191×300 with the same centred order as step 3. Put the background in an absolutely
   positioned layer under the content: colour fill, then `<img>` with `object-fit: cover`,
   `filter: blur(<bgBlur * 300/1004>px)` (scaled to the preview size), `opacity: bgOpacity/100`. Make the left panel
   transparent instead of `#ffffff`, and use the same luminance rule for the text colour. In the drawer, size the scaled
   wrapper per orientation (200×127 landscape, 127×200 portrait).

## Do not touch
- The landscape layout positions, the QR size and the `qr-cards/` S3 key names: existing cards must look the same.
- `generateQROnlyForDownload` and `/api/qr`: they work and have no text.
- `createSharedLinkAction`: the QR section exists only in edit mode, so new links get the defaults.
- `src/lib/watermark.ts` code: it gets fixed by the fonts alone.
- Theme/welcome fields in `updateSharedLink`: leave the hard-coded `theme: "minimal"`… values at `:513-519` as they are
  (event-level settings, out of scope).
- No uploads of new background images (event photos only, see the comment).
- Payments, `.env` files, prod data, secrets, R2/AWS settings, the tunnel.

## Checks
- (in Docker: `docker compose exec -T app ...`) `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- Rebuild the dev image (`docker compose build app && docker compose up -d app`), then `docker compose exec -T app fc-list | grep -ci noto` > 0.
- Local: event → Share event → Edit a link → "Download PNG card": the studio name, title, message, PIN, "Scan to view
  your photos" and the footer show as real text. Same for "Download A4 sheet". Try a Gujarati event name too.
- Portrait + a photo background (blur 8, opacity 50) + dark colour: the download matches the preview, the text is white,
  and the QR scans with a phone camera. Portrait A4 = 9 cards, landscape A4 = 6.
- Save link, close, reopen: the orientation, background, blur, opacity and **card message** are all still set.
- Delete the photo used as the background: the link reopens with no photo, and the download still works.
- Change `bgPhotoId` in the action call to a photo id from another event (React devtools or a quick script): the card
  renders with no image.
- The migration SQL has only `ALTER TABLE … ADD COLUMN` / `ADD CONSTRAINT … FOREIGN KEY` (+ index if Prisma adds one).

## Done when
- The downloaded PNG card and A4 sheet show readable text on app.photohouse.co.in (DevOps checks one download after release).
- A photographer can choose landscape or portrait, a colour or event-photo background, blur and opacity, sees it in the
  preview, gets the same in the download, and finds it still set after saving.
- Existing links download exactly the same landscape white card as before, except the text is now readable.
