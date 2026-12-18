# Review: 5. PIN boxes do not move to the next box, and are invisible in the dashboard

## Summary of changes
- `src/components/OtpInput.tsx`:
  - Added a `mounted` ref and early return in the `value` sync `useEffect` (`mounted.current && digits.length === length && value === digits.join("")`) so initial focus on mount and programmatic updates (e.g., "Generate PIN") still run, while echoed user input from `SharedLinksSection.tsx` keeps the next-box focus set by `handleChange`.
  - Updated the `isError` `useEffect` to clear `digits` (`Array(length).fill("")`) and focus box 0 (`refs.current[0]?.focus()`) whenever `isError` becomes `true`, allowing the client gallery `PinForm.tsx` (which keeps `pinValue` empty while typing) to clear and refocus on a wrong PIN.
  - Added CSS variable fallbacks on non-error inputs (`var(--theme-surface, transparent)`, `var(--theme-border, #a3a3a3)`, `var(--theme-accent, currentColor)`, `var(--theme-text, inherit)`) so dashboard boxes render visible outlines in light and dark modes while preserving gallery `--theme-*` precedence.

## Verification results
- `npx tsc --noEmit`: passed (0 errors, exit code 0).
- `npm run lint`: 50 problems (19 errors, 31 warnings) — within the 51-problem baseline on `main`; the two `react-hooks/set-state-in-effect` errors in `src/components/OtpInput.tsx` (lines 45 and 54) are pre-existing from `setDigits` and `setShaking` on `main`.
- `npm run build`: passed (exit code 0, output contains `Route (app)`).
- `git diff origin/main...HEAD --stat`: `.ai/tasks/5-pin-input-autofocus.md` and `src/components/OtpInput.tsx` only (nothing on the never-touch list; expansion within `OtpInput.tsx` was approved by Bhavin in PH-7).

## Ponytail review
**What this change does:**
In `src/components/OtpInput.tsx`, the sync effect now skips re-focusing when the parent simply echoes back the digits the user just typed, while still focusing box 1 on mount and applying external `value` changes like "Generate PIN". On `isError`, it clears the boxes and moves focus back to the first box so wrong-PIN retries work even when the parent never stores typed digits, and it adds CSS fallbacks (`#a3a3a3` border, `currentColor` focus border, `transparent` background, `inherit` text) so the boxes are outlined in the dashboard without changing the client gallery theme.

**Looks good. Ship.**
Checked `src/components/OtpInput.tsx` against both callers (`src/components/settings/SharedLinksSection.tsx` and `src/app/share/[slug]/PinForm.tsx`), `src/components/gallery/gallery.css`, and `src/app/share/[slug]/themes.ts`.

- **Not checked:** Interactive browser behavior against a live dev server (`npm run e2e` was not run as the brief did not ask for it and no unit test runner is configured; Builder reported Chromium checks on simulated callers in PH-7 comments).
