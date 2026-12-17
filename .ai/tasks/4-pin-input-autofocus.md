# 4. PIN boxes do not move to the next box, and are invisible in the dashboard

- Branch: `fix/pin-input-autofocus`
- Builder: Codex · Final review and merge: Claude
- Source: issue PH-7 ("PIN box auto movement", Bhavin): typing a PIN does not jump to the next box, and the 4 boxes
  are hard to see.

## Goal
Typing a digit in a PIN box moves the cursor to the next box, and the 4 boxes have a visible border in the
dashboard's share-link drawer. The client gallery PIN page keeps working and looking as it does now.

## Context
- One shared component: `src/components/OtpInput.tsx`. Two callers:
  - Dashboard share-link drawer: `src/components/settings/SharedLinksSection.tsx:655-661` passes
    `value={form.pin}` and `onChange={(v) => setField("pin", v)}`. **This is where both bugs show.**
  - Client gallery PIN page: `src/app/share/[slug]/PinForm.tsx:146-152`; its `onChange` only clears the error, so
    `value` never changes while typing (it is set to `""` after a wrong PIN, `:89`).
- **Focus bug (root cause):** `handleChange` (`OtpInput.tsx:51-68`) focuses box `i+1` and calls `onChange`. The
  drawer feeds that back as a new `value`, which runs the sync effect (`:38-44`); the effect focuses
  `value.length - 1`, the box just typed in. So focus jumps forward and straight back. The effect is meant only
  for outside changes (the "Generate PIN" button, `SharedLinksSection.tsx:664`, and the reset in `PinForm.tsx:89`).
- **Visibility bug:** box styles (`OtpInput.tsx:121-123`) use `var(--theme-surface)`, `var(--theme-border)`,
  `var(--theme-accent)`, `var(--theme-text)`. These are only defined inside the gallery (`.gallery-root` in
  `src/components/gallery/gallery.css:2-12`, and `src/app/share/[slug]/themes.ts:78-81`). The dashboard does not
  define them, so the `border` declaration is invalid and the boxes render with no border and no background.

## Files
- `src/components/OtpInput.tsx` - skip the sync effect when `value` is the component's own echo; add CSS
  fallbacks to the four `var()` calls.

## Steps
1. In the sync effect (`:38-44`), return early when `value === digits.join("")` (the parent just echoed what the
   user typed; `digits` is already up to date). Keep the rest of the effect as is, so "Generate PIN", the
   wrong-PIN reset and the first focus on mount still work. Keep the `eslint-disable-line` comment.
2. In the non-error style (`:123`) add fallbacks, used only where the gallery vars are missing:
   `var(--theme-surface, transparent)`, `var(--theme-border, #a3a3a3)` (neutral-400: visible on light and dark),
   `var(--theme-accent, currentColor)` for the focused box, `var(--theme-text, inherit)`.
3. Nothing else: no new props, no changes to the callers.

## Do not touch
- `src/app/share/[slug]/PinForm.tsx`, `SharedLinksSection.tsx`, gallery themes and CSS: the fix stays in the shared
  component; the gallery's own vars still win there.
- PIN storage, hashing and verify actions (`src/lib/pin.ts`, `getSharedLinkPin`, the share access check).
- Payments (`src/app/api/stripe/`, `src/lib/stripe.ts`, billing, checkout), production data, `.env*`, secrets.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- Dashboard (dev, own port, not 3000/3100): event -> Settings -> Shared links -> New link -> PIN. Type `1234`
  without touching the mouse: the cursor moves box to box and all 4 digits land. Backspace on an empty box moves
  back. "Generate PIN" fills all 4 boxes. Boxes show a grey border in light and dark mode.
- Edit an existing PIN link: the boxes start empty ("leave empty to keep current") and typing works the same.
- Client page `/share/<slug>` of a PIN link: typing 4 digits submits on the 4th; a wrong PIN shakes, clears and
  puts focus back on box 1; boxes look the same as before.

## Done when
- Typing a PIN in the dashboard drawer advances box to box with no mouse clicks.
- The 4 dashboard PIN boxes are visibly outlined.
- The client gallery PIN page behaves and looks unchanged.
- Only `src/components/OtpInput.tsx` changed.
