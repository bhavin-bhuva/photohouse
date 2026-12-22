# 14. Share panel: "QR card" button opens a blank localhost page

- Branch: `fix/qr-card-button`
- Builder: Codex · Final review and merge: Claude
- Source: PH-16 (Bhavin, 2026-12-22, screenshot of the Share event panel on app.photohouse.co.in)

## Goal
In the Share event panel, the "QR card" button on a link card opens a new tab that lands on a blank `localhost` page.
When this is done, "QR card" opens that link's QR card tools, and no photographer or client redirect points at localhost.

## Context
There are two bugs here, and the screenshot shows both of them at once.

1. **Wrong action on the button.** `src/components/settings/SharedLinksSection.tsx:323-334` (`LinkCard`): the button is
   labelled "QR card" but runs `window.open(`/api/preview/${link.id}`)`, which is the photographer's *gallery preview*.
   It has done this since `623a9ec`; later commits only renamed the label. The real QR card tools (preview, card message,
   Card / A4 / QR downloads) are in the edit drawer: `DrawerSection label="QR card"` at `:839-880` (edit mode only), and
   `handleQrDownload` at `:536-550` calls `qrCardActions.ts`. Those already work.
2. **Redirects build their absolute URL from `req.url`.** `src/app/api/preview/[linkId]/route.ts:16,31` does
   `new URL(path, req.url)`. In production the app runs `output: "standalone"` (`next.config.ts:4`) behind the
   Cloudflare tunnel. There `req.url` in a route handler is the internal origin (`http://localhost:3000`), so the 307
   sends the browser to `localhost/share/<slug>`: the blank page. `src/app/api/share-grant/[slug]/route.ts:23` has the
   same bug, and it is on the **client** path: `src/app/share/[slug]/page.tsx:191` redirects no-PIN links through it.
   The codebase already builds its public base from `process.env.NEXTAUTH_URL`, for example
   `src/app/api/auth/force-signout/route.ts:20`.

## Files
- `src/components/settings/SharedLinksSection.tsx`: the "QR card" button opens the edit drawer scrolled to the QR card section.
- `src/app/api/preview/[linkId]/route.ts`: build the redirect URLs from `NEXTAUTH_URL`.
- `src/app/api/share-grant/[slug]/route.ts`: same.

## Steps
1. `SharedLinksSection.tsx`, `LinkCard`: change the "QR card" `onClick` to open the edit drawer for the link, the same
   way Edit does (`onEdit(link)`), and say that the QR section should be shown. Smallest way to do it: give the
   `DrawerState` edit variant an optional `focus?: "qr"`. Pass it through a new `onQrCard` prop, or an optional
   second argument on `onEdit` and `openEdit` (`:986-989`).
2. In `CreateEditDrawer`, wrap the QR card `DrawerSection` (`:840`) in an element with a ref. Then, when
   `drawerState.focus === "qr"`, run `ref.current?.scrollIntoView({ block: "start" })` in a `useEffect` once on mount.
   The drawer body scrolls (`:590 overflow-y-auto`), so `scrollIntoView` works without extra code.
3. Keep the gallery preview reachable. Leave the "Preview gallery experience →" link after create (`:616-624`) as it
   is. Do not add a new preview button to the card: that is not part of this task.
4. Both route handlers: replace `req.url` as the base with `process.env.NEXTAUTH_URL ?? req.url`, for example
   `new URL(`/share/${link.slug}`, process.env.NEXTAUTH_URL ?? req.url)`. The `/login` redirect in preview counts too.
   Inline it in all 3 places. Do not write a helper for 3 lines.

## Do not touch
- `src/proxy.ts`: it also uses `request.url` for redirects. Nobody has reported a broken login redirect, and middleware
  may see a different URL. Do not change it here. If you can reproduce the same localhost redirect, note it in the PR.
- `qrCardActions.ts`, `qrCardGenerator.ts`, `QRCardPreview.tsx`: the QR generation works.
- Cookie logic in both route handlers (names, maxAge, sameSite, httpOnly).
- `.env` files and the tunnel config. Payments, prod data, secrets: always off limits.

## Checks
- (in Docker: `docker compose exec -T app ...`) `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- Local, with `NEXTAUTH_URL=http://localhost:3000`: on an event, open Share event and click "QR card" on a link. The
  edit drawer opens with the QR card section in view, and "Download card" saves a PNG.
- `curl -sI -H 'Host: app.example.com' http://localhost:3000/api/share-grant/<no-pin-slug>`: `location:` starts
  with the `NEXTAUTH_URL` value, not with the request host.
- Click "Preview gallery experience →" after creating a link: the gallery opens, with no PIN prompt.

## Done when
- Clicking "QR card" on a link card opens that link's QR card tools, in the drawer, not in a new tab.
- `/api/preview/<id>` and `/api/share-grant/<slug>` redirect to `NEXTAUTH_URL/share/<slug>` in production, not to localhost.
- After release, DevOps opens a no-PIN share link on app.photohouse.co.in and lands on the gallery.
