# 10. Pay-as-you-go billing for storage (Stripe)

- Branch: `feature/payg-billing`
- Builder: Codex · Final review and merge: Claude
- Source: PH-12, card 3 of 5 from PH-10 (Bhavin's decisions, 2026-12-18). `/security-review` is required at final review.

## Goal
A Pay-as-you-go user is charged once a month through Stripe for the storage they use above the Free plan's storage,
priced per GB on the month's average, with no fixed fee. The super admin sets the price in Settings, no code change.
Stripe stays in **test mode**.

## Needs approval
Moving this card to In Progress approves:
- **Nothing existing is deleted or changed.** The migration only adds tables and one column. No existing row is touched.
- Database (all additive, `prisma/migrations/20261219000000_payg_billing/`):
  new table `StorageSnapshot` (one row per user per day), new table `UsageInvoice` (one row per user per month), new
  column `Subscription.paymentFailedAt`.
- Payment code: `src/app/api/stripe/webhook/route.ts`, `src/lib/stripe.ts`, `src/app/dashboard/billing/actions.ts`,
  `src/app/dashboard/billing/page.tsx`, new `src/lib/billing.ts`, new `src/app/api/cron/snapshot-storage/route.ts`,
  new `src/app/api/cron/bill-storage/route.ts`, `src/app/pricing/page.tsx` (the Pay-as-you-go button).
- New settings rows (written by the admin, none by the migration): price, currency, grace days.
Not covered: Stripe live mode, `.env*`, secrets, the real Stripe account. The code refuses a live key (step 2).

## Context
- **Design (planner's choice, see "Decide")**: no Stripe subscription. Checkout runs in `setup` mode (saves a card).
  Each month our own job works out the charge from our daily numbers and creates one Stripe invoice item plus one
  invoice for the previous month; Stripe collects it. Why: the price is ours to change at any time, and the amount can
  be checked against `StorageSnapshot`. Stripe's metered prices fix the price in Stripe and take whole units only.
- Checkout today: `src/app/pricing/actions.ts` is gone (PH-11). The pricing page has no way to pay: PH-11 left "Contact
  support to switch" (`src/app/pricing/page.tsx`). `createPortalSessionAction` (`billing/actions.ts:9`) sends users with
  `cus_pending_*` (`src/app/(auth)/register/actions.ts:45`) to `/pricing`.
- **Webhook fault 1**: `route.ts:63` and `:101` read `current_period_end` from the subscription, where Stripe v20
  (`package.json:57`, `^20.4.1`) no longer has it; it is on `sub.items.data[0].current_period_end`.
  A TypeScript cast hides this. Only legacy Pro/Studio subscriptions reach these cases now, but they must work.
- **Fault 2, any price ID accepted**: already gone with `pricing/actions.ts`. The new checkout takes no input from the
  browser: the server builds the session, so the fault cannot return. Say so in the PR.
- Limits: `checkStorageLimit` (`src/lib/storage.ts:57`) is the one place uploads stop. Bhavin's "new uploads stop,
  nothing is deleted" is already true there; step 6 adds the unpaid case.
- Storage figure for billing = sum of `READY` photo sizes of the user, as `checkStorageLimit` and the billing page do
  (not `User.storageUsedBytes`, which can drift: see `scripts/sync-storage.ts`).
- Crons: pattern in `src/app/api/cron/cleanup-stale-uploads/route.ts` (POST, header `x-cron-secret` = `CRON_SECRET`).
  No scheduler is in the repo: DevOps must add the two timers (step 5). Say so in the PR.
- Users who still have an old Stripe subscription (`Subscription.stripeSubscriptionId` set) already pay a fixed price:
  never bill them by usage, or they pay twice.

## Files
- `prisma/schema.prisma`, `prisma/migrations/20261219000000_payg_billing/migration.sql` (new)
- `src/lib/stripe.ts` - refuse a live key
- `src/lib/billing.ts` (new) - pure charge calculation and settings read
- `src/lib/platform-settings.ts` - three keys and defaults
- `src/lib/storage.ts` - unpaid check in `checkStorageLimit`
- `src/app/api/stripe/webhook/route.ts` - fix and new events
- `src/app/dashboard/billing/actions.ts`, `page.tsx` - checkout action, usage and estimate
- `src/app/pricing/page.tsx` - Pay-as-you-go button
- `src/app/api/cron/snapshot-storage/route.ts`, `src/app/api/cron/bill-storage/route.ts` (new)
- `src/app/admin/settings/actions.ts`, `page.tsx`, `SettingsClient.tsx` - the three settings
- `src/lib/i18n/locales/en.ts`, `ja.ts`, `gu.ts` - texts
- `CLAUDE.md` - a short "Billing" section

## Steps
1. **Schema and migration** (hand-written, additive; never `migrate dev` on dev/prod DB):
   ```prisma
   model StorageSnapshot {
     id        String   @id @default(cuid())
     userId    String
     day       DateTime @db.Date          // UTC day
     bytes     BigInt
     user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
     @@unique([userId, day])
   }
   model UsageInvoice {
     id              String   @id @default(cuid())
     userId          String
     month           String                 // "2026-12", the month billed
     averageBytes    BigInt                 // billable average above the free storage, as bytes
     amountMinor     Int                    // smallest currency unit
     currency        String
     pricePerGbMinor String                 // price used, decimal text
     status          String                 // PENDING | INVOICED | SKIPPED | FAILED
     stripeInvoiceId String?
     createdAt       DateTime @default(now())
     user            User     @relation(fields: [userId], references: [id], onDelete: Cascade)
     @@unique([userId, month])
   }
   ```
   `User` gets `storageSnapshots` and `usageInvoices` relations; `Subscription` gets `paymentFailedAt DateTime?`.
   Generate the SQL with `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` against
   a scratch Postgres 16 migrated to current `main`, then run `prisma generate`.
2. **`stripe.ts`**: in `getStripe()`, throw unless the key starts with `sk_test_`, or `STRIPE_LIVE_OK=true`.
   (Live mode needs Bhavin's separate OK; this makes it impossible by accident.)
3. **`platform-settings.ts`**: keys `payg_price_per_gb_minor` (default `""` = not set), `payg_currency` (default `""`),
   `payg_grace_days` (default `"7"`). Settings page: three inputs (price as a decimal in major units, e.g. `0.50`;
   currency as a 3-letter code; grace days 0-90), validated server-side; price stored as minor units
   (`Math.round(x*100)`, a safe integer > 0). Until price and currency are set, checkout is off.
4. **`billing.ts`** (no Stripe import, so it is testable):
   - `computeCharge({ dailyBytes: bigint[], daysInMonth, freeBytes, pricePerGbMinor }): { billableGbMonths: number, amountMinor: number }`:
     `sum(max(0, b - freeBytes)) / daysInMonth / 1024³` GB, times price, `Math.round`. Days with no snapshot count as 0
     (so a mid-month joiner is pro-rated). Free storage = `getPlanStorageLimits().FREE`.
5. **Crons** (POST, `x-cron-secret`, same 401 as the others):
   - `snapshot-storage` (daily): for every user whose `Subscription.planTier = PAY_AS_YOU_GO`, upsert today's
     `StorageSnapshot` (UTC date) with the READY photo sum. Safe to run twice a day.
   - `bill-storage` (monthly, run on the 2nd): month = previous UTC month. For every PAY_AS_YOU_GO user with a real
     `stripeCustomerId` (not `cus_pending_`) **and `stripeSubscriptionId` null**, skip if price/currency unset (return
     `{error}` 409 before doing anything). Create the `UsageInvoice` row first (`PENDING`; the unique key stops a double
     run), compute, then: amount 0 or below 50 minor units -> status `SKIPPED`. Otherwise
     `stripe.invoiceItems.create({ customer, amount, currency, description: "Storage <month>: average <x> GB above <free> GB free" })` then
     `stripe.invoices.create({ customer, collection_method: "charge_automatically", auto_advance: true, pending_invoice_items_behavior: "include" })`,
     both with `idempotencyKey` = `payg-<userId>-<month>`; set `INVOICED` and `stripeInvoiceId`. A Stripe error sets
     `FAILED` for that user and goes on to the next; re-running bills only `FAILED`/missing rows. Return a count summary.
   - Nothing here reads a price or amount from the request.
6. **Unpaid limit** (`checkStorageLimit`): if the plan is PAY_AS_YOU_GO and `paymentFailedAt` is older than
   `payg_grace_days`, return `allowed: false` (existing callers already refuse the upload). Nothing is deleted;
   galleries stay online. `used`/`limit` unchanged so the banner still works. Add a clear message key for the unpaid case.
7. **Checkout** (`billing/actions.ts`, new `startPaygCheckoutAction`): needs a session, price and currency set, user not
   already PAY_AS_YOU_GO with a card; creates a Stripe customer if the user has `cus_pending_*` (metadata `userId`);
   `stripe.checkout.sessions.create({ mode: "setup", customer, currency, client_reference_id: userId, success_url, cancel_url })`
   with URLs built from `NEXTAUTH_URL`, then redirect. **No price ID, no amount, no plan from the browser.** Pricing page:
   the Pay-as-you-go button calls it for signed-in Free users (replaces "Contact support"); signed-out users go to sign-up.
8. **Webhook** (keep signature check, dedupe, logging):
   - Fix both `current_period_end` reads to `sub.items.data[0].current_period_end` (drop the `unknown` casts).
   - `checkout.session.completed`: if `session.mode === "setup"`: take userId from `client_reference_id`, load the
     setup intent's payment method, set it as the customer's default (`customers.update` invoice_settings), then in one
     transaction set `Subscription.stripeCustomerId` = real customer, `planTier` PAY_AS_YOU_GO, `status` active,
     `paymentFailedAt` null, and `User.storageLimit` = `getStorageLimitForTier("PAY_AS_YOU_GO")`. The existing
     subscription-mode branch stays for legacy.
   - `invoice.payment_failed`: find the Subscription by `stripeCustomerId`; only if `stripeSubscriptionId` is null,
     set `status: "past_due"` and `paymentFailedAt` (only if still null). `invoice.paid`: clear both (`active`, null).
9. **Billing page**: for PAY_AS_YOU_GO, show this month so far: average billable GB so far and the estimated bill
   `(sum of this month's snapshots over the free line + today's over-free bytes × days left) / daysInMonth` via
   `computeCharge`, with the price per GB; label "estimate". Show a past-due notice (with the grace end date) when
   `paymentFailedAt` is set. Use locale keys. Keep the portal button and invoices.
10. **Texts** in `en`, `ja`, `gu`. **`CLAUDE.md`**: a "Billing" section: flow, tables, crons, settings, the test-key guard.

## Do not touch
- Anything with Stripe live mode, `.env*`, secrets, DNS, AWS/R2, the tunnel, production data.
- `User.storageUsedBytes`, the storage override logic (PH-10), plan gating (PH-11), `src/lib/cullingService.ts`.
- `StripePlan` and `/admin/plans` (left as they are; unused by this flow).
- Do not delete or rewrite any existing migration.

## Checks
- `npx prisma generate`, `npx tsc --noEmit` clean · `npm run lint` not above `main`'s count · build has `Route (app)`
- `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` exits 0 on a throwaway
  Postgres 16 after applying all migrations (own container name and port, removed afterwards).
- Throwaway `npx tsx` check (do not commit) of `computeCharge`: 30-day month, free 1 GB, user at 3 GB every day, 0.50/GB
  -> 2 GB × 50 = 100; 15 days at 3 GB -> 50; storage under 1 GB -> 0; one decimal-price case rounds correctly.
- Against the throwaway DB, call the two crons with and without the secret (401), twice in a row (no duplicate
  `StorageSnapshot`/`UsageInvoice`), with price unset (409, no rows), and with a user that has `stripeSubscriptionId`
  set (skipped). Stripe calls cannot run on the host: mock them or say what was not run.
- A start with a `sk_live_` key throws; `sk_test_` works.
- `grep -rn "current_period_end" src | grep -v generated` shows only `items.data[0]` reads.
- Manual test (Bhavin, after release, Stripe test mode, card 4242...): Free user -> Pay-as-you-go -> card saved ->
  plan changes; set price; call `bill-storage` once; a test invoice appears in Stripe; `4000000000000341` card ->
  `payment_failed` -> past-due notice.

## Done when
- A Free user can add a card in test mode and becomes Pay-as-you-go; the admin sets price, currency and grace days.
- Daily snapshots are stored; the monthly job creates exactly one invoice per user per month for storage above the free
  amount; the billing page shows usage so far and the estimate.
- A failed payment stops new uploads after the grace period, deletes nothing; a paid invoice restores them.
- The webhook reads the period end correctly; checkout takes no price from the browser; live keys are refused.
