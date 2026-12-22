# End-to-end test

`share-flow.ts` drives a real browser through the main customer path and fails (exit 1) if any check fails:

1. Photographer signs in, creates an event, uploads two generated JPEGs (browser → storage, multipart).
2. Both thumbnails load from storage.
3. A public share link with downloads is created from the event page.
4. A logged-out visitor sees only `thumbs/` and `previews/` objects in the gallery and lightbox, never an original.
5. The single-photo download is the uploaded original, byte for byte.
6. An unknown photo id gets 404; a request without the share cookie gets 401.
7. The test event is deleted again (with its storage objects). `E2E_KEEP=1` keeps it.

## Run

Against the dev stack (`docker compose up`, app on `http://localhost:3000`, storage configured in `.env.local`):

```bash
npx playwright install chromium        # once; on Linux also: sudo npx playwright install-deps chromium
E2E_EMAIL=test@photo.com E2E_PASSWORD='<seed password from prisma/seed.ts>' npm run e2e
```

Run it on the host, not in the app container: the container is Alpine, where Playwright's Chromium does not run.
Use `localhost`, not `127.0.0.1`: the bucket CORS policy allows `http://localhost:3000` only.

| Variable | Default | |
| --- | --- | --- |
| `E2E_EMAIL`, `E2E_PASSWORD` | (required) | A photographer account with room for one more event |
| `E2E_BASE_URL` | `http://localhost:3000` | Anything but localhost is refused unless `E2E_ALLOW_REMOTE=1` |
| `E2E_OUT` | a new temp folder | Generated photos, the downloaded file, a screenshot on failure |
| `E2E_KEEP` | unset | `1` keeps the test event for a look |

Never point it at production: it creates and deletes a real event every run.

## Two-studio isolation

Register a second photographer at `/register` on the dev stack. Set `E2E_OTHER_EMAIL` and
`E2E_OTHER_PASSWORD` to that account's credentials alongside the usual login before running
`npm run e2e`. A fresh browser context checks that the second studio cannot list the event,
open its detail, settings or selections pages, or get a gallery cookie via preview.
Omit both variables to skip this check.

## Team membership

Use a studio owner for the first login. The run creates a single-use link for a temporary
member and joins in a separate browser context. It checks link reuse, access to the owner's
event, and denial of Billing and Team. The owner removes the member (deleting the test login)
and the next event request must go to login. If interrupted after joining, remove the
`e2e-member-…@example.test` account from Team.
