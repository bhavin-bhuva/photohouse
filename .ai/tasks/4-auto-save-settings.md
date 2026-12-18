# 4. Settings save on their own (no Save buttons)

- Branch: `feature/auto-save-settings`
- Builder: Codex · Final review and merge: Claude
- Source: issue PH-6 ("Auto Save Settings", Bhavin, screenshot of `/dashboard/events/<id>/settings#event-details`).
  Plan review 2026-12-17: Bhavin wants `/dashboard/profile` done in this same card; the shared-link modal keeps "Save link".

## Goal
On the event settings page and on `/dashboard/profile`, every change saves by itself; the photographer never presses
a Save button. Destructive or sensitive actions (danger zone, resets, password change, shared-link create/edit) keep
their confirm dialog or button. When this is done, the six "Save ..." buttons are gone and each of those sections
shows a small "Saving… / Saved" status instead.

## Context
- The page is `src/app/dashboard/events/[id]/settings/page.tsx`; sections live in `src/components/settings/`.
  Only three sections still have a Save button:
  - `EventDetailsSection.tsx` - title, date, description, cover photo. `handleSave` `:75-114`, button `:245-288`
    (has `data-save-trigger`). Calls `updateEventDetails` (`settings/actions.ts:19`), which rejects an empty title/date.
  - `GalleryCustomisationSection.tsx` - theme, custom colours, welcome screen, animation, title/subtitle, toggles.
    `handleSave` `:509-546`, button `:833-857` (next to the Preview button, which stays). Calls `updateEventGallery`
    (`actions.ts:88`), which rejects plan-locked themes/animations.
  - `WatermarkSection.tsx` - override, enabled, source, position, opacity slider. `handleSave` `:115-126`, button
    `:350-376`. **Existing bug:** the `orig*` values (`:91-95`) have no setters, so after a save the section stays
    "dirty" forever. With auto-save that would re-save in a loop; this task must fix it.
- Already auto-saving (house pattern to follow): `CullingSection.tsx:194-216` saves each toggle/select at once with
  a toast. Face detection, photo groups and shared-link list actions are immediate actions already.
- Stays explicit on purpose (the "sensitive / danger" part of the request):
  - Danger zone (archive, revoke all links, delete event) - `DangerZoneSection.tsx` confirm dialogs.
  - Culling reset (`CullingSection.tsx:95`) and face-data delete (`FaceDetectionSection.tsx:58`, type DELETE) dialogs.
  - The shared-link create/edit modal "Save link" (`SharedLinksSection.tsx:915`): it creates a link and sets who can
    open the gallery (PIN/password/none). Creating something and changing access are actions, not settings. Bhavin
    confirmed at plan review: keep it.
- Each section reports "dirty" to `SettingsShell` (`SettingsShell.tsx:101`), which warns on tab close
  (`:133-143`) and on in-page navigation (`requestNavigation`). Keep this: it now covers the short wait before a save
  and a change that failed to save.
- `SettingsShell.tsx:159-168`: Cmd/Ctrl+S clicks `button[data-save-trigger]`; with no Save buttons it is dead code.
- i18n: these sections are still English-only (old code), but new UI text must not be hardcoded (repo `CLAUDE.md`).
  `profile.saving` / `profile.saved` already exist in all three locales (`en.ts:288-289`, `ja.ts:285-286`,
  `gu.ts:285-286`); add the same two strings to `common`.

- Profile page `src/app/dashboard/profile/page.tsx` renders three forms that still have Save buttons, all built on
  `useActionState` with uncontrolled inputs (`defaultValue`):
  - `PersonalInfoForm.tsx:122-166` - name only (email is read-only). Action `updatePersonalInfoAction`
    (`profile/actions.ts:10`), rejects an empty name. **Keep** `ChangePasswordSection` (`:26-104`) and its submit
    button exactly as is: a password change is sensitive.
  - `StudioBrandingForm.tsx:447-522` (`StudioBrandingForm`) - studio name, tagline, website, phone, address, brand
    colour (`color` state + hidden input). Action `updateStudioProfileAction` (`actions.ts:29`), rejects an empty
    studio name. The logo upload (`LogoUpload`, `:108-144`) already saves at once; leave it.
  - `StudioBrandingForm.tsx:315-432` (`WatermarkSettings`) - enabled, position, opacity (already in state + hidden
    inputs). Action `updateWatermarkSettingsAction` (`actions.ts:64`).
  - The Theme toggle in "Appearance" already applies at once.
- **Existing bug (must fix, auto-save makes it constant):** `updateStudioProfileAction` (`actions.ts:41-52`) also
  writes `watermarkEnabled`, `watermarkPosition`, `watermarkOpacity`, but the branding form never sends them, so
  every branding save sets the default watermark to off / BOTTOM_RIGHT / 55. The watermark has its own action.
- The profile page has no unsaved-changes warning today; this task does not add one.

## Files
- `src/hooks/useAutoSave.ts` (new) - the shared debounce hook below (used by settings and profile, so it lives in
  `src/hooks/` next to `useUploadQueue`).
- `src/components/settings/EventDetailsSection.tsx` - auto-save, remove the Save button.
- `src/components/settings/GalleryCustomisationSection.tsx` - auto-save, remove the Save button (keep Preview).
- `src/components/settings/WatermarkSection.tsx` - auto-save, origin setters, remove the Save button.
- `src/components/settings/SettingsShell.tsx` - delete the Cmd/Ctrl+S block only.
- `src/app/dashboard/profile/PersonalInfoForm.tsx` - name auto-saves; Save button gone; password section unchanged.
- `src/app/dashboard/profile/StudioBrandingForm.tsx` - `StudioBrandingForm` and `WatermarkSettings` auto-save.
- `src/app/dashboard/profile/actions.ts` - `updateStudioProfileAction` stops writing the watermark fields.
- `src/lib/i18n/locales/en.ts`, `ja.ts`, `gu.ts` - add `common.saving`, `common.saved`; remove the three unused
  `profile.*.saveButton` keys.

## Steps
1. Create `src/hooks/useAutoSave.ts` (no `"use client"` needed; only client components import it):
   ```ts
   import { useEffect, useRef, useState } from "react";

   // Debounced auto-save. `save` resolves false on failure; a failed value is not retried until it changes.
   export function useAutoSave(values: unknown, isDirty: boolean, save: () => Promise<boolean>, delay = 800) {
     const key = JSON.stringify(values);
     const saveRef = useRef(save);
     useEffect(() => { saveRef.current = save; });
     const failedKey = useRef<string | null>(null);
     const [saving, setSaving] = useState(false);
     useEffect(() => {
       if (!isDirty || saving || key === failedKey.current) return;
       const t = setTimeout(async () => {
         setSaving(true);
         const ok = await saveRef.current();
         failedKey.current = ok ? null : key;
         setSaving(false);
       }, delay);
       return () => clearTimeout(t);
     }, [key, isDirty, saving, delay]);
     return saving;
   }
   ```
   Why this shape: a change made while a save is in flight is saved right after it (when `saving` goes false the
   section is still dirty); an error (empty title, plan-locked theme, server error) is not retried in a loop.
2. In each of the three sections, turn `handleSave` into `async function save(): Promise<boolean>`:
   - Snapshot the current values at the top, run the same client validation (return `false` and set the error
     message on failure), call the same server action, on `result.error` set the error and return `false`.
   - On success: clear the error, set every `orig*` to **the exact snapshot values that were sent, untrimmed**
     (today `EventDetailsSection` sets `origName` to the trimmed title; with a trailing space the form would stay
     dirty and the same value would save again on every edit). Then `router.refresh()` (keeps the sidebar badges
     and event name current), set "saved" status, return `true`.
   - No toast per auto-save (it would fire after every typing pause). The inline status replaces it.
   - Call `const saving = useAutoSave({ ...all form values }, isDirty, save);` and remove `useTransition`/`isPending`
     where it was only used for saving.
   - `EventDetailsSection`: values are `{ title, date, description, selectedCoverPhotoId }`. Keep sending the trimmed
     title/description to the server as today. Picking a cover in the picker modal (`confirmPicker`) saves through the
     same path. Remove the unused `onSaved` prop only if nothing passes it (page.tsx does not).
   - `GalleryCustomisationSection`: values are every form field incl. `customTheme`. Keep the Preview button.
   - `WatermarkSection`: change `const [origX] = useState(...)` to `const [origX, setOrigX] = useState(...)` for all
     five and set them on success.
3. Replace each Save button with one status line, `role="status" aria-live="polite"`, small muted text, e.g.
   `<p className="text-xs text-neutral-500 dark:text-neutral-400">`: `t.common.saving` while `saving`,
   `t.common.saved` for ~2 s after a success (reuse the existing `savedStatus` + `setTimeout`), empty otherwise.
   Use `const t = useT()` from `@/lib/i18n` for these two strings only. Keep the existing red error box.
4. Add to the `common` block of all three locales: en `saving: "Saving…", saved: "Saved"`, ja
   `saving: "保存中…", saved: "保存しました"`, gu `saving: "સેવ થઈ રહ્યું છે…", saved: "સેવ થયું"` (copied from
   `profile`). All three, or `tsc` fails.
5. `SettingsShell.tsx`: delete the Cmd/Ctrl+S branch in `handleKey` (`:159-168`) and its comment; keep Alt+1-8.
   Leave `dirtyMap`, `beforeunload` and `requestNavigation` as they are.
6. `profile/actions.ts`, `updateStudioProfileAction`: delete the `rawOpacity` line and the three `watermark*` fields
   from `data`. On first create the schema defaults apply (`prisma/schema.prisma:123-125`: true / BOTTOM_RIGHT / 55).
   Do not change the other actions or their signatures.
7. Profile forms: drop `useActionState` in the three auto-saving forms; call the same actions directly.
   - Give each `<form>` a `ref` and keep `onSubmit={(e) => e.preventDefault()}` (Enter must not reload the page).
   - Make the text inputs controlled so changes re-render: `PersonalInfoForm` one `name` state; `StudioBrandingForm`
     one `useState` object for studioName/tagline/website/phone/address (keep each input's `name` attribute) plus the
     existing `color`. `WatermarkSettings` already has `enabled`/`position`/`opacity` state.
   - Keep a `saved` state holding the last saved values (initialised from props); `isDirty` =
     `JSON.stringify(values) !== JSON.stringify(saved)`.
   - `save()`: snapshot `values`, `const r = await <action>(null, new FormData(formRef.current!))`; on `"error" in r`
     set the error and return `false`; else `setSaved(snapshot)`, set "saved" status, return `true`. (The hidden
     inputs are already rendered with the latest state when the debounced save runs.)
   - `useAutoSave(values, isDirty, save)`; replace the sticky save bar with the same status line as step 3, using the
     existing `t.profile.saving` / `t.profile.saved`. Keep the red error box.
   - `PersonalInfoForm`: `ChangePasswordSection`, `AvatarSection` and the read-only email stay untouched.
8. Remove `saveButton` from `profile.personalInfo`, `profile.studio`, `profile.watermark` in all three locales
   (`en.ts:296,318,334`, `ja.ts`/`gu.ts:293,315,331`); nothing else uses them.

## Do not touch
- `settings/actions.ts` and every other server action: validation, ownership checks and plan checks stay as they are
  (the only server change is step 6).
- `DangerZoneSection.tsx`, `FaceDetectionSection.tsx`, `CullingSection.tsx`, `PhotoGroupsSection.tsx`,
  `SharedLinksSection.tsx` (incl. the link modal's "Save link"): already immediate or deliberately confirmed.
- `ChangePasswordSection` and `changePasswordAction`, `LogoUpload` / `saveLogoKeyAction`, `ThemeToggle`.
- `updatePersonalInfoAction` and `updateWatermarkSettingsAction` (only `updateStudioProfileAction` changes, step 6).
- Payments (`src/app/api/stripe/`, `src/lib/stripe.ts`, billing, checkout), production data, `.env*`, secrets.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- `grep -rn "Save Event Details\|Save Gallery Settings\|Save Watermark Settings\|data-save-trigger" src` returns nothing.
- `grep -n "saving:\|saved:" src/lib/i18n/locales/{en,ja,gu}.ts` shows the new keys in each `common` block.
- On the dev stack (port 3000, do not start your own), open an event's settings:
  - Type in Event title, stop: "Saving…" then "Saved"; reload, the new title is there and in the sidebar.
  - Clear the title: red "Event title is required.", no request loop (Network tab shows no repeated calls);
    closing the tab warns about unsaved changes.
  - Toggle a gallery option and drag the watermark opacity slider: one save after you stop, not one per step;
    after it saves, closing the tab does **not** warn (watermark origin fix).
  - Type a title with a trailing space: it saves once, not repeatedly.
  - Danger zone, culling reset and face-data delete still ask for confirmation.
- On `/dashboard/profile`:
  - Change your name, the studio tagline and the brand colour: each saves after you stop; reload shows the values.
  - Set the default watermark to on / BOTTOM_LEFT / 30, then edit the studio tagline; reload: the watermark is still
    on / BOTTOM_LEFT / 30 (step 6 bug fix).
  - Clear the studio name: "Studio name is required.", not saved, no repeated requests.
  - Change password still needs its button; pressing Enter in a branding field does not reload the page.

## Done when
- The event settings page and `/dashboard/profile` have no Save buttons (except Change password and the shared-link
  modal); changes persist about a second after the last edit, with a visible "Saving… / Saved" status.
- Saving studio branding no longer changes the default watermark.
- Invalid or rejected values show the error, are not saved, are not retried in a loop, and still trigger the
  unsaved-changes warning.
- Destructive actions and the shared-link create/edit modal still need an explicit confirm/save.

## Risks
- Every pause in typing is one server action plus `router.refresh()` of a heavy page (~17 queries). The 800 ms
  debounce keeps this to a few calls per edit; if it feels slow, raise the delay, do not drop the refresh.
- Leaving the page inside the 800 ms window loses that last edit. On event settings the existing unsaved-changes
  warning covers it; the profile page has no such warning (none today either).
- Website is `type="url"` with no server validation: a half-typed URL is saved as typed, as it would be today on Save.
