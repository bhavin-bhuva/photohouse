# PH-12 review (Antigravity)

- Branch: `feature/payg-billing` (`d92a80e`)
- Brief: `.ai/tasks/10-payg-billing.md` (amended by Bhavin: separate `-item`/`-invoice` idempotency keys, INR only)
- Assumed load: single PhotoHouse deployment with a small-to-medium pool of photographers running daily snapshot and monthly billing crons.

What this change does: Adds INR-only Pay-as-you-go billing settings, card-setup Checkout with no browser-supplied price or plan, daily `READY`-byte storage snapshots, monthly usage invoicing above the Free allowance (with separate item and invoice idempotency keys), billing-page usage estimates, overdue upload blocking after a grace period, and fixes legacy webhook `current_period_end` reads to use `items.data[0]`.

## Round 2 verification (`d92a80e`)

All three round-1 findings are resolved cleanly:

1. **Paid invoice clearing overdue state** (`src/app/api/stripe/webhook/route.ts:116-119`) — `invoice.paid` now checks `stripe.invoices.list({ customer, status: "open", limit: 1 })` and skips clearing `status`/`paymentFailedAt` while any invoice remains open.
2. **Billing cron error logging and DB write isolation** (`src/app/api/cron/bill-storage/route.ts:74-87`) — Stripe errors are logged before marking `FAILED`; the `INVOICED` update is in its own `try/catch` that logs `userId`, `month`, and `invoice.id`, leaves the row `PENDING` to prevent re-billing, counts it as `failed`, and continues the batch.
3. **Distinct overdue upload error** (`src/lib/storage.ts:61,92`, `src/lib/s3.ts:44-45,86-87`, `src/lib/multipart.ts:77-78`, `src/lib/i18n/locales/{en,ja,gu}.ts`) — `checkStorageLimit` returns `overdue: Boolean(overdue)` (leaving `used`, `limit`, `percentUsed` untouched). Photo, cover, and multipart upload actions return the localized `billing.paymentOverdue` message when overdue, and callers (`CoverPhotoUpload.tsx:62`, `uploadEngine.ts:88-91`) surface that error string directly.

## Checks run (round 2 on `d92a80e`)

- Diff scope: 23 files total vs `origin/main` (brief's files, plus `src/lib/s3.ts` and `src/lib/multipart.ts` for finding 3, and this review file). No existing migrations modified; no `Do not touch` files modified.
- `npx tsc --noEmit`: passed (exit 0).
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below `main` baseline of 51 (19 errors, 32 warnings).
- `npm run build`: passed (exit 0) and produced `Route (app)` including `/api/cron/bill-storage` and `/api/cron/snapshot-storage`.
- `grep -rn "current_period_end" src | grep -v generated` (round 1, unchanged in `d92a80e`): only `items.data[0].current_period_end` (`src/app/api/stripe/webhook/route.ts:100`, `:145`).
- Stripe key guard (round 1, unchanged in `d92a80e`): `sk_live_fake` throws `Stripe test key required`; `sk_test_fake` passes.
- `computeCharge` / `graceEnd` (round 1, unchanged in `d92a80e`): all 30-day, 15-day, under-free, rounding, boundary, and 0d/7d grace cases passed.
- Stripe SDK v20 types (round 1): `SubscriptionItems.d.ts:53`, `InvoicesResource.d.ts:139`, `Checkout/SessionsResource.d.ts:55` verified.

## Verdict

Looks good. Ship.

Notes for Final review / DevOps / Bhavin:
- `/security-review` is required at final review.
- DevOps must schedule two authenticated `POST` timers (`x-cron-secret` = `CRON_SECRET`): daily `/api/cron/snapshot-storage` and `/api/cron/bill-storage` on the 2nd of each month.
- Stripe stays in test mode (`sk_live_` refused unless `STRIPE_LIVE_OK=true`). Bhavin sets the INR rate in Admin Settings and runs the test-card flow after release.
- Reconcile stranded `PENDING` rows and old failures with Stripe before manual retries.

Not checked: Real Stripe test-mode API calls (no Stripe key on host) and disposable Postgres migration drift (not re-run in this review; Builder reported exit 0).
