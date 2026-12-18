# PH-12 review (Antigravity)

- Branch: `feature/payg-billing` (`3a67ff3`)
- Brief: `.ai/tasks/10-payg-billing.md` (amended by Bhavin: separate `-item`/`-invoice` idempotency keys, INR only)
- Assumed load: single PhotoHouse deployment with a small-to-medium pool of photographers running daily snapshot and monthly billing crons.

What this change does: Adds INR-only Pay-as-you-go billing settings, card-setup Checkout with no browser-supplied price or plan, daily `READY`-byte storage snapshots, monthly usage invoicing above the Free allowance (with separate item and invoice idempotency keys), billing-page usage estimates, overdue upload blocking after a grace period, and fixes legacy webhook `current_period_end` reads to use `items.data[0]`.

## Must fix

1. **Any paid invoice clears overdue state even when another invoice is still unpaid** (`src/app/api/stripe/webhook/route.ts:111-125`)
   - **What this is:** Handles `invoice.payment_failed` and `invoice.paid` to pause or restore Pay-as-you-go uploads.
   - **Problem:** `invoice.paid` unconditionally sets `status: "active"` and `paymentFailedAt: null` for the customer without checking whether another invoice is still unpaid. If January's invoice (`in_jan`) fails on Feb 2 and February's invoice (`in_feb`) is paid on Mar 2 — or an older invoice's `invoice.paid` webhook arrives out of order after `in_jan` failed — uploads turn back on while `in_jan` is still overdue.
   - **Fix:** Before clearing on `invoice.paid`, call `const open = await stripe.invoices.list({ customer, status: "open", limit: 1 });` and only clear `status` and `paymentFailedAt` when `open.data.length === 0`.
   - **If we skip it:** Customers who still owe an overdue invoice can resume uploading as soon as any other invoice pays or arrives out of order.

## Should fix

2. **DB failure after invoice creation stops the billing batch, and Stripe errors are swallowed** (`src/app/api/cron/bill-storage/route.ts:64-80`)
   - **What this is:** Creates the Stripe invoice item and invoice per user, then marks `UsageInvoice` as `INVOICED`.
   - **Problem:** The `catch` block discards the error with no log, so failed invoices leave no reason in server logs. In addition, the `INVOICED` update sits outside `try/catch`: if it hits a transient DB error for user 1 of 50, the route crashes with HTTP 500, leaves user 1 `PENDING` with no logged `invoice.id`, and skips users 2–50.
   - **Fix:** Log the error inside `catch` (`console.error("[bill-storage]", userId, month, err)`). Wrap the `INVOICED` update in its own `try/catch` that logs `userId`, `month`, and `invoice.id`, leaves the row `PENDING` (so it cannot be re-billed), increments `failed`, and continues the loop.
   - **If we skip it:** Failed charges are hard to diagnose, and one brief DB error halts invoicing for the rest of the batch.

3. **Overdue users see "Storage limit reached" instead of a payment-overdue error on upload** (`src/lib/storage.ts:86-92`, `src/lib/s3.ts:43-44`, `src/lib/s3.ts:84-85`, `src/lib/multipart.ts:76-77`)
   - **What this is:** `checkStorageLimit` blocks new uploads once a failed payment passes `payg_grace_days`.
   - **Problem:** `checkStorageLimit` returns `allowed: false` with no flag for the overdue case, so upload callers return `"STORAGE_LIMIT_REACHED"` / `"Storage limit reached."`. An overdue photographer using 2 GB of 100 GB gets a full-storage error even with 98 GB free (brief step 6 asked for a clear message key for the unpaid case).
   - **Fix:** Return `overdue: Boolean(overdue)` from `checkStorageLimit` (keeping `used`, `limit`, and `percentUsed` unchanged), and return a distinct unpaid-payment error from `s3.ts` and `multipart.ts` when `overdue` is true.
   - **If we skip it:** Photographers hit a misleading "storage full" error instead of knowing they need to resolve an overdue payment.

## Checks run

- Diff scope: 20 files changed, all within the brief's `Files` list and Bhavin's approved scope (no existing migrations rewritten, no `Do not touch` files modified).
- `npx tsc --noEmit`: passed (exit 0).
- `npm run lint`: 43 problems (19 errors, 24 warnings) — below `main` baseline of 51 (19 errors, 32 warnings).
- `npm run build`: passed (exit 0) and produced `Route (app)` including `/api/cron/bill-storage` and `/api/cron/snapshot-storage`.
- `grep -rn "current_period_end" src | grep -v generated`: only `items.data[0].current_period_end` (`src/app/api/stripe/webhook/route.ts:100`, `:145`).
- Stripe key guard (`npx tsx`): `sk_live_fake` throws `Stripe test key required`; `sk_test_fake` passes.
- `computeCharge` / `graceEnd` (`npx tsx`):
  - 30d at 3 GB, free 1 GB, 50 paise/GB → `{ billableGbMonths: 2, amountMinor: 100 }`
  - 15d at 3 GB, free 1 GB, 50 paise/GB → `{ billableGbMonths: 1, amountMinor: 50 }`
  - 30d at 0.5 GB, free 1 GB, 50 paise/GB → `{ billableGbMonths: 0, amountMinor: 0 }`
  - 30d at 2.5 GB, free 1 GB, 33 paise/GB → `{ billableGbMonths: 1.5, amountMinor: 50 }`
  - 30d at 1 GB + 1 byte, free 1 GB, 50 paise/GB → `{ billableGbMonths: 9.31e-10, amountMinor: 0 }`
  - `graceEnd` 0d / 7d match exact UTC offsets.
- Stripe SDK v20 types verified: `SubscriptionItems.d.ts:53` has `current_period_end`; `InvoicesResource.d.ts:139` has `pending_invoice_items_behavior`; `Checkout/SessionsResource.d.ts:55` confirms `currency` is required in `setup` mode without `payment_method_types`.

## Verdict

Verdict: fix 1, 2 and 3 first.

Not checked: Real Stripe test-mode API calls (no Stripe key on host; manual card test after release) and disposable Postgres migration drift (not re-run in this review; Builder reported exit 0).
