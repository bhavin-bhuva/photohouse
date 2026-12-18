# PH-12 review (Antigravity)

- Branch: `feature/payg-billing` (`b0485ac`) · PR: #39
- Brief: `.ai/tasks/10-payg-billing.md` (amended by Bhavin: separate `-item`/`-invoice` idempotency keys, INR only)
- Assumed load: single PhotoHouse deployment with a small-to-medium pool of photographers running daily snapshot and monthly billing crons.

What this change does: Adds INR-only Pay-as-you-go billing settings, card-setup Checkout with no browser-supplied price or plan, daily `READY`-byte storage snapshots, monthly usage invoicing above the Free allowance (with draft-first recovery and separate item/invoice idempotency keys), billing-page usage estimates and open-invoice links, overdue upload blocking after a grace period, and fixes legacy webhook `current_period_end` reads to use `items.data[0]`.

## Round 3 verification (`b0485ac`, fixing final-review findings)

All six final-review findings are cleanly resolved with no regressions found:

1. **Pending Pay-as-you-go users can add a card** (`src/app/dashboard/billing/page.tsx:81,225-228`) — Shows `startPaygCheckoutAction` on Billing when `PAY_AS_YOU_GO`, `stripeSubscriptionId` is null, `stripeCustomerId` starts with `cus_pending_`, and `pricePerGbMinor > 0`.
2. **Draft-first invoice recovery & exact billing** (`src/app/api/cron/bill-storage/route.ts:111-154`) — Creates draft with `currency`, `auto_advance: false`, `pending_invoice_items_behavior: "exclude"`, and `metadata: { userId, month }`; persists `stripeInvoiceId` right away; recovers drafts by ID or metadata on retry; adds the item with `invoice: invoice.id` (no live Free allowance in description) only when the draft has zero lines; checks `total`, line count (`=== 1`), and `!has_more` before setting `auto_advance: true`.
3. **Past failures & downgraded users billed** (`src/app/api/cron/bill-storage/route.ts:25-51`) — Selects users with snapshots in the billed month regardless of current `planTier` (still requiring a real customer and no `stripeSubscriptionId`), and queues `FAILED` rows from earlier months using each row's own `month` and quoted amount.
4. **Visible failures & stuck rows** (`src/app/api/cron/bill-storage/route.ts:45-60,108`, `src/app/api/cron/snapshot-storage/route.ts:14-24`) — Logs and counts `PENDING` rows once as `stuck`; wraps each snapshot in `try/catch` and logs failures; both crons return HTTP 500 when `failed` or `stuck` is non-zero.
5. **Overdue state accuracy** (`src/app/api/stripe/webhook/route.ts:26-29,80-87,120-142`) — `invoice.payment_failed` retrieves the invoice and marks overdue only when `invoice.status === "open"`; `invoice.voided` and `invoice.marked_uncollectible` clear like `invoice.paid`; clearing drops the `planTier` filter; `setup`-mode checkout checks `hasOpenInvoice(customer)` before clearing `status`/`paymentFailedAt`.
6. **Open invoice amount & payment link** (`src/app/dashboard/billing/page.tsx:138-150`) — Shows `inv.total` for non-paid invoices and links `open` invoices to `hosted_invoice_url` on both desktop and mobile.

## Round 2 verification (`d92a80e`, earlier)

All three round-1 findings remain resolved (`hasOpenInvoice` check on `invoice.paid`, error logging and isolated `INVOICED` DB write in `bill-storage`, and distinct localized `billing.paymentOverdue` upload error in `storage.ts`, `s3.ts`, `multipart.ts`, and `en`/`ja`/`gu` locales).

## Checks run (round 3 on `b0485ac`)

- Diff scope (`fecd659..b0485ac`): 4 files (`bill-storage/route.ts`, `snapshot-storage/route.ts`, `webhook/route.ts`, `billing/page.tsx`), no schema changes.
- `npx tsc --noEmit`: passed (exit 0).
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below `main` baseline of 51 (19 errors, 32 warnings).
- `npm run build`: passed (exit 0) and produced `Route (app)` including `/api/cron/bill-storage` and `/api/cron/snapshot-storage`.
- Earlier verified unchanged checks: `current_period_end` only on `items.data[0]`, `sk_live_` key guard, `computeCharge` / `graceEnd` edge cases.

## Verdict

Looks good. Ship.

Notes for Final review / DevOps / Bhavin:
- Final reviewer can re-review `fecd659..b0485ac` and merge PR #39.
- DevOps cron timers (`POST`, `x-cron-secret: $CRON_SECRET`): daily `/api/cron/snapshot-storage`, and `/api/cron/bill-storage` on the 2nd of each month.
- Release webhook events: `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `invoice.voided`, and `invoice.marked_uncollectible`.
- Stripe stays in test mode; Bhavin sets the INR rate in Admin Settings and runs the test-card flow after release.

Not checked: Real Stripe test-mode API calls (no Stripe key on host) and disposable Postgres migration drift (no schema change in `b0485ac`; Builder reported exit 0).
