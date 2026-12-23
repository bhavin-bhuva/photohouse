# 15. QR card: fix the boxes in downloads, add orientation and background

- Branch: `feature/qr-card-customisation`
- Builder: Codex · Final review and merge: Claude
- Source: PH-17 (Bhavin, 2026-12-22, screenshot of the QR card section in the edit drawer). Re-plan 2026-12-22 after
  Bhavin's answers: the background image is a **new upload** (not an event photo); Japanese fonts are skipped.

## Goal
Every downloaded QR card (PNG card and A4 sheet) shows its text, not empty boxes. Photographers can also choose, for each
link, a portrait or landscape card and a background: a colour, or an image they upload, with blur and opacity
settings. The choice is saved with the link, and the drawer preview matches the download.

## Needs approval
No existing data is deleted or changed. The new columns all have defaults or are null, so existing links keep the card they have today.
- **Database schema + migration** `prisma/migrations/<timestamp>_qr_card_style/migration.sql`: 5 new columns on `SharedLink`,
  no foreign keys: `qrCardOrientation TEXT NOT NULL DEFAULT 'landscape'`, `qrCardBgColor TEXT NULL`,
  `qrCardBgS3Key TEXT NULL` (the uploaded background image), `qrCardBgBlur INTEGER NOT NULL DEFAULT 0`,
  `qrCardBgOpacity INTEGER NOT NULL DEFAULT 100`.
- New uploads go to the existing bucket under `photographers/{ownerId}/events/{eventId}/qr-bg/` (no bucket or CORS
  change: the presigned browser PUT already works for logos and covers). Only that link's own background file is
  deleted, and only when it is replaced, removed, or its link or event is deleted.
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
  the bottom. `generateA4Sheet` (`:199-236`) tiles 2×3 cards. The logo is fetched from S3 with `GetObjectCommand` +
  `streamToBuffer` (`:164-183`); copy that for the background.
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
- **Upload pattern to copy: the studio logo.** `getPresignedLogoUploadUrl` in `src/lib/s3.ts:149-182` (size cap
  signed into the URL, sanitised filename, 300 s expiry, not counted against storage). The client is
  `src/app/dashboard/profile/StudioBrandingForm.tsx:120-150` (object-URL preview, `fetch(url, { method: "PUT" })`, then
  a save action). The save action checks the key prefix so nobody can point at another user's file:
  `src/app/dashboard/profile/actions.ts:94-96`.
- Rule (CLAUDE.md): an `s3Key` is never passed to a client component. The client gets a signed URL
  (`getCloudfrontSignedUrl`, as the event page does for thumbnails, `page.tsx:123-131`).
- S3 cleanup is by explicit key lists: event delete `settings/actions.ts:347-385`, link delete
  `revokeSharedLinkAction` in `src/app/dashboard/events/[id]/actions.ts:379-393`, delete all links `revokeAllLinksAction` in `settings/actions.ts:311-329`.

## Files
- `Dockerfile`: install fonts in the `dev` and `runner` stages.
- `prisma/schema.prisma` + new migration: the 5 `SharedLink` columns.
- `src/lib/qrCardGenerator.ts`: orientation, background colour/image/blur/opacity, portrait layout, and an A4 grid per orientation.
- `src/lib/s3.ts`: `getPresignedQrBgUploadUrl(sharedLinkId, filename, contentType, size)`.
- `src/app/dashboard/events/[id]/qrCardActions.ts`: accept the style options, validate them, and load the background image.
- `src/app/dashboard/events/[id]/settings/actions.ts`: save the style fields in `updateSharedLink`, delete the old
  background on replace/remove, and add background keys to the cleanup in `deleteEventAction` and the delete-all-links action.
- `src/app/dashboard/events/[id]/actions.ts`: on single link delete (`:390`), delete its background file.
- `src/app/dashboard/events/[id]/page.tsx`: select the saved card fields and give the client a signed background URL.
- `src/components/settings/SharedLinksSection.tsx`: the controls, the upload, the form state, loading saved values, passing them to the preview and the downloads.
- `src/components/QRCardPreview.tsx`: orientation and background in the preview.
- `src/lib/i18n/locales/en.ts`, `ja.ts`, `gu.ts`: labels for the new controls.

## Steps
1. **Fonts (the bug).** In `Dockerfile`, in both the `dev` and the `runner` stage, before `USER`/`CMD`:
   `RUN apk add --no-cache fontconfig font-noto font-noto-gujarati`. In the SVG `font-family` lists in
   `qrCardGenerator.ts`, put `'Noto Sans'` / `'Noto Serif'` / `'Noto Sans Mono'` first, keeping the generic fallback
   (`sans-serif`, `serif`, `monospace`). Check in the rebuilt container with `fc-list | grep -ci noto` (> 0); if
   `Noto Sans Mono` is not in `font-noto`, use `monospace` only. No CJK fonts (Bhavin: skip).
2. **Schema.** Add to `SharedLink`, next to the `// QR Card` block (`schema.prisma:302-305`):
   `qrCardOrientation String @default("landscape")` (values: landscape | portrait), `qrCardBgColor String?`
   (`#rrggbb`, null = white), `qrCardBgS3Key String?`, `qrCardBgBlur Int @default(0)` (0-20),
   `qrCardBgOpacity Int @default(100)` (10-100). Generate the migration with
   `docker compose exec -T app npx prisma migrate dev --name qr_card_style`. Read the SQL: it must only `ADD COLUMN`.
3. **Upload URL** (`s3.ts`). Add `getPresignedQrBgUploadUrl(sharedLinkId, filename, contentType, fileSizeBytes)`,
   copied from `getPresignedLogoUploadUrl`, with these differences: any studio member with access may call it.
   Look the link up with `db.sharedLink.findFirst({ where: { id, event: eventAccess(session.user.id) }, select: { eventId: true, event: { select: { userId: true } } } })`.
   Accept only `contentType` in `image/jpeg | image/png | image/webp`. Cap it with a `MAX_QR_BG_BYTES = 10 MB` constant
   next to the others. Key: `photographers/${event.userId}/events/${eventId}/qr-bg/${Date.now()}-${safeName}`.
   Like logos, it does not count against storage.
4. **Generator** (`qrCardGenerator.ts`). Add to `QRCardParams`: `orientation: "landscape" | "portrait"`,
   `bgColor?: string`, `bgImage?: Buffer`, `bgBlur: number`, `bgOpacity: number`.
   - Size: landscape 1004×638 (as now), portrait 638×1004 (the same business card, standing up).
   - Background: the base canvas is `bgColor ?? white`. When `bgImage` is set: `sharp(bgImage).rotate().resize(W, H, { fit: "cover" })`,
     then `.blur(bgBlur)` only when `bgBlur > 0` (sharp's sigma; 0 = sharp), then
     `.ensureAlpha(bgOpacity / 100)` (check in the output that it really fades; if a PNG with its own alpha ignores
     it, `.removeAlpha()` first), and composite it first, before the strip and text. If sharp throws on the image, render without it.
   - Text colour: pick dark text (as now) or white text from the background colour's luminance
     (`0.299r+0.587g+0.114b < 140`, so white text on dark). With an image, use the colour under it (white if none).
     The photographer controls contrast with the opacity.
   - The QR always keeps its own white quiet zone (`qrGenerator.ts:34` draws it on white), so it stays scannable on any background.
   - Portrait layout, centred (`text-anchor="middle"`, x = W/2): logo (centred) at the top, then studio name, event
     title, message and PIN pill, then the 320 px QR centred horizontally in the lower half (top ≈ H − 320 − 150), then
     "Scan to view your photos" under it, the footer, and the brand strip. No divider in portrait. Landscape stays exactly as it is.
   - A4 (`generateA4Sheet`): grid from `cards[0].orientation`: landscape 2 cols × 3 rows (as now), portrait 3 cols × 3
     rows (3×638+2×8 = 1930 ≤ 2480; 3×1004+2×8 = 3028 ≤ 3508). Keep `slots = min(cards.length, cols*rows)`.
5. **One validator.** In a plain (not `"use server"`) module, for example `src/lib/qr-card-style.ts`, write
   `parseQrCardStyle(input, { ownerId, eventId })`. It returns orientation (one of the 2 values, else landscape),
   bgColor (`/^#[0-9a-f]{6}$/i`, else null), blur clamped to 0-20, opacity clamped to 10-100, and bgS3Key: a string only
   if it starts with `photographers/${ownerId}/events/${eventId}/qr-bg/` and has no `..`, else null (same idea as
   `profile/actions.ts:94-96`). Both the download actions and the save action use it. Leave one small assert-based
   self-check, or cover these cases in the PR description.
6. **Download actions** (`qrCardActions.ts`). Widen the `opts` of `generateQRCardForDownload` and
   `generateA4SheetForDownload` to `{ showPin, customMessage, orientation, bgColor, bgS3Key, bgBlur, bgOpacity }`.
   These are the unsaved values in the drawer, the same way `customMessage` works today. `bgS3Key`: `undefined` = use
   the saved `qrCardBgS3Key`, `null` = none, string = a fresh upload. Add `id`, `userId` to `event` and
   `qrCardBgS3Key` to the `fetchLinkCardData` select. Validate with step 5, then fetch the key from S3 (copy
   `qrCardGenerator.ts:164-183`); if that fails, render with no image. A4 passes `Array(9).fill(params)`.
7. **Save** (`settings/actions.ts`). Add the style fields to `UpdateSharedLinkData`, with
   `qrCardBgS3Key?: string | null` (`undefined` = keep, `null` = remove, string = new key). Validate with step 5 and
   write them in `updateSharedLink`. When the saved key changes, `deleteS3Object(oldKey)` after the update
   (best-effort, same as the existing cleanups). Add the links' `qrCardBgS3Key` values to the key list in
   `deleteEventAction` (`:359-368`) and in `revokeAllLinksAction` (`:323`, read the keys before `deleteMany`). In
   `revokeSharedLinkAction` (`actions.ts:390`; its `include` already loads `link.qrCardBgS3Key`), remove the file after the delete.
8. **Load saved values.** `page.tsx` sharedLink select: add `showPinOnCard, customCardMessage` and the style fields.
   Map each row so the client gets `qrCardBgUrl` (`getCloudfrontSignedUrl(key)`) and never the key itself. Add these
   to `SharedLinkRow` (no `qrCardBgS3Key` there). `formFromLink`: fill `showPinOnCard`, `cardMessage` (saved message,
   else the default) and the style fields from the row.
9. **Drawer controls** (QR section, under "Card message"): orientation as 2 buttons (Landscape / Portrait); background
   colour as `<input type="color">` with a "White" reset; background image as an "Upload image" button
   (`<input type="file" accept="image/jpeg,image/png,image/webp">`) plus "Remove". Copy the logo flow: show an object
   URL at once, get the presigned URL, `PUT` the file, and keep the returned key in form state (`bgS3Key`). "Remove"
   sets it to `null`. Show the Blur slider (0-20) and the Opacity slider (10-100 %) only when there is an image. Pass
   all of them into `handleQrDownload`'s `opts` and into the `UpdateSharedLinkData` in the save path (`:502-520`).
   Every label goes in `en.ts`, `ja.ts` and `gu.ts` (under `shareModal`), read with `t.…`; no new hard-coded text.
10. **Preview** (`QRCardPreview.tsx`): add `orientation`, `bgColor`, `bgImageUrl` (object URL of a fresh upload, else
   the saved signed URL), `bgBlur`, `bgOpacity`. Portrait = 191×300 with the same centred order as step 4. Put the
   background in an absolutely positioned layer under the content: colour fill, then `<img>` with
   `object-fit: cover`, `filter: blur(<bgBlur * 300/1004>px)` (scaled to the preview size), `opacity: bgOpacity/100`.
   Make the left panel transparent instead of `#ffffff`, and use the same luminance rule for the text colour. In the
   drawer, size the scaled wrapper per orientation (200×127 landscape, 127×200 portrait).

## Do not touch
- The landscape layout positions, the QR size and the `qr-cards/` S3 key names: existing cards must look the same.
- `generateQROnlyForDownload` and `/api/qr`: they work and have no text.
- `createSharedLinkAction`: the QR section exists only in edit mode, so new links get the defaults.
- `src/lib/watermark.ts` code: it gets fixed by the fonts alone.
- Theme/welcome fields in `updateSharedLink`: leave the hard-coded `theme: "minimal"`… values at `:513-519` as they are
  (event-level settings, out of scope).
- `checkStorageLimit` and storage counters: backgrounds are not counted, the same as logos and covers.
- Bucket CORS, `scripts/setup-s3-cors.ts`, R2/AWS settings, payments, `.env` files, prod data, secrets, the tunnel.

## Checks
- (in Docker: `docker compose exec -T app ...`) `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- Rebuild the dev image (`docker compose build app && docker compose up -d app`), then `docker compose exec -T app fc-list | grep -ci noto` > 0.
- Local: event → Share event → Edit a link → "Download PNG card": the studio name, title, message, PIN, "Scan to view
  your photos" and the footer show as real text. Same for "Download A4 sheet". Try a Gujarati event name too.
- Portrait + uploaded image (blur 8, opacity 50) + dark colour: the download matches the preview, the text is white,
  and the QR scans with a phone camera. Portrait A4 = 9 cards, landscape A4 = 6.
- Save link, close, reopen: the orientation, background image, colour, blur, opacity and **card message** are all still set.
- Replace the image and save: the old object is gone from the bucket. Delete the link: its image is gone too.
- Call `updateSharedLink` / the download action with a `bgS3Key` from another event or another owner (a quick script
  or devtools): it is ignored (no image), not loaded.
- Upload a 12 MB file or a `.gif`: refused with a clear message.
- The migration SQL has only `ALTER TABLE "SharedLink" ADD COLUMN …`.

## Done when
- The downloaded PNG card and A4 sheet show readable text on app.photohouse.co.in (DevOps checks one download after release).
- A photographer can choose landscape or portrait, a colour or an uploaded background image, blur and opacity, sees it
  in the preview, gets the same in the download, and finds it still set after saving.
- Existing links download exactly the same landscape white card as before, except the text is now readable.
