# 7. Logo update

- Branch: `feature/logo-update`
- Builder: Codex · Final review and merge: Claude
- Source: PH-9 "Logo Update" (Bhavin): use the attached logos everywhere for PhotoHouse

## Goal
The app shows "PhotoHouse" as plain text, generic camera icons, and the default Next.js favicon. When this is done,
every place that shows PhotoHouse's own mark uses the supplied logo, readable in light and dark theme.

## Context
Attachments on PH-9 (`"$MULTICA_CLI_PATH" issue get <PH-9 id> --output json` and `issue comment list` give the ids;
`"$MULTICA_CLI_PATH" attachment download <id> -o <dir outside the repo>`):
- `PhotoHouse.zip` (issue): `PhotoHouse-light.svg` (dark text, for **light** backgrounds), `PhotoHouse-dark.svg` (white
  text, for **dark** backgrounds), both 621x112; `PhotoHouse-icon.svg`, 112x112. The PNGs in it are not needed.
- `favicon.ico` (16/32/48) and `apple-icon.png` (180x180 on #0A0A0A): on the Planner's comment, made from the icon SVG.

Extract the zip outside the repo (`python3 -I -m zipfile -e <zip> <dir>`; `unzip` is not installed).

The theme is `data-theme` on `<html>`, set before paint (`src/app/layout.tsx:40`); Tailwind's `dark:` follows it
(`src/app/globals.css:3`). Showing one of two images with `dark:` classes therefore needs no client code.
The supplied amber, #D99A4E, is already the app's brand colour.

Where the mark is today:
- `src/app/(auth)/layout.tsx:7`, `src/components/MobileNav.tsx:92` and `:134`, `src/app/dashboard/page.tsx:145-147`,
  `src/app/pricing/page.tsx:90`: name as text
- `src/app/admin/Sidebar.tsx:132-139`: camera box and name; this sidebar is always dark (`bg-neutral-900`)
- `src/app/share/[slug]/PasswordForm.tsx:96-101`: camera box, always shown
- `src/app/share/[slug]/PinForm.tsx:116-121`: camera box, only when the studio has no logo
- `src/app/favicon.ico`: Next.js default
- `docs/*.html:16-20` (8 files, identical block; `index.html` has none): camera box and name, on a dark sidebar

## Files
New:
- `public/brand/logo-light.svg`, `public/brand/logo-dark.svg`, `public/brand/icon.svg` - supplied SVGs, unedited
- `src/app/icon.svg` (copy of the icon SVG), `src/app/apple-icon.png` - Next.js adds the `<link>` tags itself
- `docs/logo-dark.svg` - copy; the docs site serves only `docs/`
- `src/components/ui/Logo.tsx`

Changed:
- `src/app/favicon.ico` - replaced
- `src/app/(auth)/layout.tsx`, `src/components/MobileNav.tsx`, `src/app/dashboard/page.tsx`, `src/app/admin/Sidebar.tsx`
- `src/app/pricing/page.tsx` - line 90 only
- `src/app/share/[slug]/PasswordForm.tsx`, `src/app/share/[slug]/PinForm.tsx`
- `docs/style.css` and the 8 `docs/*.html` files with `sidebar-logo-mark`

## Steps
1. Add the image files above.
2. `src/components/ui/Logo.tsx`, no props and no `"use client"`:
   ```tsx
   /* eslint-disable @next/next/no-img-element */
   // Both files load; the theme shows one, so there is no flash and no client code.
   export function Logo() {
     return (
       <>
         <img src="/brand/logo-light.svg" alt="PhotoHouse" width={621} height={112} className="h-6 w-auto dark:hidden" />
         <img src="/brand/logo-dark.svg" alt="PhotoHouse" width={621} height={112} className="hidden h-6 w-auto dark:block" />
       </>
     );
   }
   ```
3. Replace the text with `<Logo />` in the auth layout, both MobileNav places, the dashboard header and the pricing
   header. Drop the text `<span>`s and the now unused text classes on the MobileNav `<Link>`. Keep the links.
4. Admin sidebar: remove the camera box and the name `<p>`; above the panel label put
   `<img src="/brand/logo-dark.svg" alt={t.app.name} width={621} height={112} className="h-6 w-auto" />`. Do not use
   `<Logo />` here: the admin area is `data-theme="light"` but the sidebar is dark. Keep the label and close button.
5. PasswordForm and PinForm: replace the camera box with `<img src="/brand/icon.svg" ... />`, `h-14 w-14` and `h-16 w-16`,
   `alt="PhotoHouse"`. In PinForm change only the fallback branch; a studio's own logo stays as it is.
   For these and step 4 use the repo's `// eslint-disable-next-line @next/next/no-img-element`.
6. Docs: in the 8 files, replace the `sidebar-logo-mark` div and the `sidebar-logo-name` line with
   `<img class="sidebar-logo-img" src="logo-dark.svg" alt="PhotoHouse">` directly above the `sidebar-logo-label` line.
   In `style.css` replace the mark and name rules (lines 52-60) with
   `.sidebar-logo-img { display: block; height: 24px; width: auto; margin-bottom: 4px; }`.

## Do not touch
- Payments: in `src/app/pricing/` only the header logo on line 90. No checkout, plan, billing or Stripe code.
- Studio branding: uploaded logos, watermarks, QR cards, `WelcomeScreen`, `GalleryHeader`, `GalleryHero`.
- "PhotoHouse" in sentences, page titles, translations and the "Shared via / Powered by PhotoHouse" footers: stays text.
- Emails, the maintenance page (its name is an admin setting), and camera icons that mean "photo" or "cover".
- `docs/screenshots/`, `.env*`, production data.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`, and lists `/icon.svg` and `/apple-icon.png`
- `grep -rn "t.app.name" src/app` finds only the admin sidebar's `alt`
- `grep -rlE "sidebar-logo-(mark|name)" docs` finds nothing
- `git diff origin/main -- src/app/pricing` shows only the header logo

## Done when
- Login, register, dashboard (desktop and mobile, plus the mobile drawer) and pricing show the wordmark, dark text in
  light theme and white text in dark theme, and it follows the theme toggle.
- The admin sidebar and docs sidebar show the white-text wordmark with their label below it.
- The password page, and the PIN page of a studio without a logo, show the house icon; a studio with a logo is unchanged.
- The browser tab shows the house icon instead of the Next.js one (hard refresh: browsers cache favicons).
