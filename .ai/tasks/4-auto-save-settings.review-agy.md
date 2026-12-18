# Review: 4. Settings save on their own (no Save buttons)

## Summary of changes
- `src/hooks/useAutoSave.ts` (new):
  - Adds `useAutoSave(values, isDirty, save, delay = 800)` to debounce saves, serialize in-flight saves (`saving`), prevent retry loops on rejected/failed values (`failedKey`) until the user changes an input, and manage `saving` / `showSaved` (auto-cleared after 2 s) / `failed` state.
  - Adds `useFormAutoSave(values, action)` wrapping `useAutoSave` for `FormData`-based profile forms, tracking the last saved `values` snapshot and server-returned errors.
- `src/components/settings/EventDetailsSection.tsx`, `GalleryCustomisationSection.tsx`, `WatermarkSection.tsx`:
  - Replace explicit Save buttons and toast notifications with `useAutoSave` and an accessible inline status line (`role="status" aria-live="polite"`) using `t.common.saving` / `t.common.saved` (and `t.common.saveFailed` on thrown errors).
  - Update `orig*` tracking on save success using the exact untrimmed snapshot values (and a functional guard for `selectedCoverPhotoId`), fixing the trailing-space re-save edge case and the pre-existing `WatermarkSection` bug where missing origin setters kept the section permanently dirty.
  - Keep the Preview button in `GalleryCustomisationSection.tsx` and keep `DangerZoneSection`, `CullingSection`, `FaceDetectionSection`, `PhotoGroupsSection`, and `SharedLinksSection` (including "Save link") unchanged.
- `src/components/settings/SettingsShell.tsx`:
  - Removes the dead `Cmd/Ctrl+S` save-button click handler while keeping `Alt+1-8`, `dirtyMap`, `beforeunload`, and `requestNavigation`.
- `src/app/dashboard/profile/PersonalInfoForm.tsx`, `StudioBrandingForm.tsx`, `actions.ts`:
  - Convert `PersonalInfoForm`, `StudioBrandingForm`, and `WatermarkSettings` to controlled inputs with `useFormAutoSave` and `onSubmit={(e) => e.preventDefault()}`, removing the three sticky Save bars while leaving `ChangePasswordSection`, `AvatarSection`, and `LogoUpload` untouched.
  - Remove `rawOpacity` and the `watermarkEnabled`, `watermarkPosition`, and `watermarkOpacity` writes from `updateStudioProfileAction` in `src/app/dashboard/profile/actions.ts` so saving studio branding no longer resets the default watermark.
- `src/lib/i18n/locales/en.ts`, `ja.ts`, `gu.ts`:
  - Add `common.saving`, `common.saved`, and `common.saveFailed`; remove the three unused `profile.*.saveButton` keys.

## Verification results
- `npx tsc --noEmit`: passed (exit code 0, 0 errors).
- `npm run lint`: 51 problems (19 errors, 32 warnings) — matches the `main` baseline; 0 findings in any modified or added files.
- `npm run build`: passed (exit code 0, output contains `Route (app)` including `/dashboard/events/[id]/settings` and `/dashboard/profile`).
- `grep -rn "Save Event Details\|Save Gallery Settings\|Save Watermark Settings\|data-save-trigger" src`: 0 matches.
- `grep -n "saving:\|saved:" src/lib/i18n/locales/{en,ja,gu}.ts`: confirmed `saving` and `saved` in `common` (and `profile`) across all three locales.
- `git diff --stat origin/main...HEAD`: `.ai/tasks/4-auto-save-settings.md` and the 11 files in the brief's `## Files` list only; nothing on the never-touch list.

## Ponytail review
**What this change does:**
Removes the six manual Save buttons across event settings (`EventDetailsSection`, `GalleryCustomisationSection`, `WatermarkSection`) and `/dashboard/profile` (`PersonalInfoForm`, `StudioBrandingForm`, `WatermarkSettings`), replacing them with an 800 ms debounced `useAutoSave` / `useFormAutoSave` hook and an inline `Saving… / Saved` status line. It also fixes two existing bugs exposed by auto-save: `WatermarkSection` now updates its origin state on save so it clears the unsaved-changes flag, and `updateStudioProfileAction` no longer overwrites default watermark settings when branding changes. Password changes, shared-link creation/editing, and all destructive or reset confirmations remain explicit.

**Looks good. Ship.**
Checked `src/hooks/useAutoSave.ts`, `src/components/settings/EventDetailsSection.tsx`, `src/components/settings/GalleryCustomisationSection.tsx`, `src/components/settings/WatermarkSection.tsx`, `src/components/settings/SettingsShell.tsx`, `src/components/settings/SettingsContext.tsx`, `src/app/dashboard/events/[id]/settings/page.tsx`, `src/app/dashboard/events/[id]/settings/actions.ts`, `src/app/dashboard/profile/page.tsx`, `src/app/dashboard/profile/PersonalInfoForm.tsx`, `src/app/dashboard/profile/StudioBrandingForm.tsx`, `src/app/dashboard/profile/actions.ts`, `prisma/schema.prisma`, and `src/lib/i18n/locales/{en,ja,gu}.ts`, plus callers across `src/`.

- **Not checked:** Interactive end-to-end persistence and reload checks against the live dev stack on `:3000` (which requires an authenticated session; per `AGENTS.md`, no local dev server was started).
