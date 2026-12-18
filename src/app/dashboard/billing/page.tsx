import { startPaygCheckoutAction } from "./actions";
import { billingSettings, computeCharge, graceEnd } from "@/lib/billing";
import { getPlanStorageLimits } from "@/lib/platform-settings";
import { resolveEventLimit } from "@/lib/plans";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { stripe } from "@/lib/stripe";
import { getServerT } from "@/lib/i18n/server";
import { getEventLimits } from "@/lib/platform-settings";
import { formatStorageSize } from "@/lib/storage";
import { ManageBillingButton } from "./ManageBillingButton";
import type { PlanTier } from "@/generated/prisma/client";

// ─── Config ───────────────────────────────────────────────────────────────────


// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDate(date: Date) {
  return date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function formatAmount(amount: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: 0,
  }).format(amount / 100);
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function BillingPage() {
  const [t, session] = await Promise.all([getServerT(), getServerSession(authOptions)]);
  if (!session) redirect("/login");

  const [user, eventLimits] = await Promise.all([
    db.user.findUnique({
      where: { id: session.user.id },
      include: {
        subscription: true,
        events: {
          include: { photos: { where: { status: "READY" }, select: { size: true } } },
        },
      },
    }),
    getEventLimits(),
  ]);
  if (!user) redirect("/api/auth/force-signout");

  const sub = user.subscription;
  const plan: PlanTier = sub?.planTier ?? "FREE";
  const isPaid = plan !== "FREE";
  const isCanceled = sub?.status === "canceled";
  const hasRealCustomer = sub?.stripeCustomerId && !sub.stripeCustomerId.startsWith("cus_pending_");
  const canManage = isPaid && !!hasRealCustomer;

  // Usage
  const eventCount = user.events.length;
  const storageUsed = user.events.flatMap((e) => e.photos).reduce((s, p) => s + p.size, 0);
  let canAddCard = false;
  let usage = null;
  if (isPaid && !sub?.stripeSubscriptionId) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const days = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).getUTCDate();
    const [snapshots, { FREE: freeBytes }, { pricePerGbMinor, graceDays }] = await Promise.all([
      db.storageSnapshot.findMany({ where: { userId: user.id, day: { gte: start, lte: today } } }),
      getPlanStorageLimits(), billingSettings(),
    ]);
    canAddCard = !!sub?.stripeCustomerId.startsWith("cus_pending_") && pricePerGbMinor > 0;
    const dailyBytes = snapshots.map(s => s.bytes);
    if (!snapshots.some(s => +s.day === +today)) dailyBytes.push(BigInt(storageUsed));
    const elapsed = today.getUTCDate();
    const average = computeCharge({ dailyBytes, daysInMonth: elapsed, freeBytes, pricePerGbMinor });
    const estimate = computeCharge({
      dailyBytes: dailyBytes.concat(Array(days - elapsed).fill(BigInt(storageUsed))),
      daysInMonth: days, freeBytes, pricePerGbMinor,
    });
    usage = (
      <div className="mb-4 space-y-1 text-sm">
        <p>{t.billing.average} · {average.billableGbMonths.toFixed(2)} GB</p>
        {pricePerGbMinor > 0 && <p>{t.billing.estimate} · ₹{((estimate.amountMinor < 50 ? 0 : estimate.amountMinor) / 100).toFixed(2)}
          {" · "}₹{(pricePerGbMinor / 100).toFixed(2)}/GB</p>}
        {sub?.paymentFailedAt && <p role="alert" className="text-status-error">
          {t.billing.unpaid} {graceEnd(sub.paymentFailedAt, graceDays).toISOString().slice(0, 10)} UTC
        </p>}
      </div>
    );
  }
  const effectiveStorage = user.storageLimitOverride ?? user.storageLimit;
  const storageLimit = Number(effectiveStorage);
  const storagePercent = Math.min(Math.round((storageUsed / storageLimit) * 100), 100);
  const storageLimitLabel = formatStorageSize(effectiveStorage);

  const eventLimitNum = resolveEventLimit(plan, eventLimits, user.maxEventsOverride);
  const eventLimitLabel = eventLimitNum != null ? String(eventLimitNum) : "Unlimited";

  type StatusKey = "active" | "trialing" | "past_due" | "canceled" | "incomplete";
  const statusKey = (sub?.status ?? "active") as StatusKey;
  const statusLabel = t.billing.status[statusKey] ?? sub?.status ?? "Active";

  const STATUS_COLOR: Record<string, string> = {
    active:     "bg-status-success",
    trialing:   "bg-brand",
    past_due:   "bg-status-error",
    canceled:   "bg-neutral-400",
    incomplete: "bg-status-warning",
  };

  // Fetch recent invoices from Stripe (non-blocking)
  type InvoiceRow = {
    id: string;
    date: string;
    description: string;
    amount: React.ReactNode;
    status: string;
    pdfUrl: string | null;
  };
  let invoices: InvoiceRow[] = [];
  if (canManage && sub?.stripeCustomerId) {
    try {
      const list = await stripe.invoices.list({
        customer: sub.stripeCustomerId,
        limit: 10,
      });
      invoices = list.data.map((inv) => {
        const amount = formatAmount(inv.status === "paid" ? inv.amount_paid : inv.total, inv.currency);
        return {
          id: inv.id,
          date: new Date((inv.created) * 1000).toLocaleDateString("en-US", {
            year: "numeric", month: "short", day: "numeric",
          }),
          description: inv.description ?? (inv.lines.data[0]?.description ?? "Subscription"),
          amount: inv.status === "open" && inv.hosted_invoice_url
            ? <a className="underline" href={inv.hosted_invoice_url}>{amount}</a>
            : amount,
          status: inv.status ?? "paid",
          pdfUrl: inv.invoice_pdf ?? null,
        };
      });
    } catch {
      // Silently fail — invoices are non-critical
    }
  }

  const INVOICE_STATUS_COLOR: Record<string, string> = {
    paid:   "bg-status-success",
    open:   "bg-status-warning",
    void:   "bg-neutral-400",
    draft:  "bg-neutral-400",
  };

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950">

      {/* ── Header ── */}
      <header className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4 sm:px-6">
          <Link
            href="/dashboard"
            className="rounded-lg p-1.5 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
            aria-label={t.nav.backToDashboard}
          >
            <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M11.78 5.22a.75.75 0 0 1 0 1.06L8.06 10l3.72 3.72a.75.75 0 1 1-1.06 1.06l-4.25-4.25a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 0Z" clipRule="evenodd" />
            </svg>
          </Link>
          <h1 className="text-base font-medium text-neutral-900 dark:text-neutral-50">
            {t.billing.title}
          </h1>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">

        {/* ── Plan card ── */}
        <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-white/[0.08] dark:bg-neutral-900 sm:p-6">
          <h2 className="mb-4 text-sm font-medium text-neutral-900 dark:text-neutral-100">
            {t.billing.planSection}
          </h2>

          <div className="flex flex-col gap-5 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
            {/* Plan info */}
            <div className="space-y-2.5">
              {/* Plan name + badge */}
              <div className="flex items-center gap-3">
                <span className="text-2xl font-medium text-neutral-900 dark:text-neutral-50">
                  {t.pricing.plans[plan === "FREE" ? "free" : "payg"].name}
                </span>
              </div>

              {/* Status */}
              <div className="flex items-center gap-2 text-sm">
                <span className="text-neutral-500 dark:text-neutral-400">{t.billing.statusLabel}:</span>
                <span className="inline-flex items-center gap-1.5 text-neutral-900 dark:text-neutral-100">
                  <span className={`h-1.5 w-1.5 rounded-full ${STATUS_COLOR[statusKey] ?? STATUS_COLOR.active}`} />
                  {statusLabel}
                </span>
              </div>

              {/* Next billing */}
              {!usage && <div className="flex items-center gap-2 text-sm">
                <span className="text-neutral-500 dark:text-neutral-400">{t.billing.nextBillingLabel}:</span>
                <span className="font-medium text-neutral-900 dark:text-neutral-50">
                  {sub?.currentPeriodEnd && !isCanceled
                    ? formatDate(sub.currentPeriodEnd)
                    : t.billing.noBilling}
                </span>
              </div>}
            </div>

            {/* CTA */}
            <div className="sm:shrink-0 sm:self-start">
              {canAddCard ? (
                <form action={startPaygCheckoutAction}>
                  <button className="w-full rounded-lg bg-brand-600 p-3 text-white">{t.billing.addCard}</button>
                </form>
              ) : canManage ? (
                <ManageBillingButton fullWidthMobile />
              ) : !isPaid && (
                <Link
                  href="/pricing"
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-neutral-900 px-5 py-3 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-neutral-50 dark:text-neutral-900 dark:hover:bg-neutral-200 sm:w-auto sm:py-2.5"
                >
                  {t.billing.upgradeButton}
                </Link>
              )}
            </div>
          </div>

          {/* Notes */}
          {!isPaid && (
            <p className="mt-5 rounded-xl bg-neutral-50 px-4 py-3 text-sm text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
              {t.billing.freePlanNote}
            </p>
          )}
          {isCanceled && (
            <p className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
              {t.billing.canceledNote}
            </p>
          )}
        </div>

        {/* ── Usage card ── */}
        <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-white/[0.08] dark:bg-neutral-900 sm:p-6">
          <h2 className="mb-4 text-sm font-medium text-neutral-900 dark:text-neutral-100">
            {t.billing.usageSection}
          </h2>

          {usage}
          {/* Progress bars */}
          <div className="space-y-4">
            {/* Events progress */}
            {eventLimitNum != null && (
              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-medium text-neutral-700 dark:text-neutral-300">{t.billing.eventsLabel}</span>
                  <span className="tabular-nums text-neutral-500 dark:text-neutral-400">
                    {t.billing.eventsUsed(eventCount, eventLimitLabel)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                  <div
                    className={`h-full rounded-full ${eventCount >= eventLimitNum ? "bg-brand" : "bg-neutral-900 dark:bg-neutral-100"}`}
                    style={{ width: `${Math.min((eventCount / eventLimitNum) * 100, 100)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Storage progress */}
            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-medium text-neutral-700 dark:text-neutral-300">{t.billing.storageLabel}</span>
                <span className="tabular-nums text-neutral-500 dark:text-neutral-400">
                  {t.billing.storageUsed(formatBytes(storageUsed), storageLimitLabel)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <div
                  className={`h-full rounded-full transition ${
                    storagePercent >= 95 ? "bg-status-error" : storagePercent >= 80 ? "bg-brand" : "bg-neutral-900 dark:bg-neutral-100"
                  }`}
                  style={{ width: `${storagePercent}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* ── Invoice history ── */}
        {invoices.length > 0 && (
          <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-white/[0.08] dark:bg-neutral-900 sm:p-6">
            <h2 className="mb-4 text-sm font-medium text-neutral-900 dark:text-neutral-100">
              Invoices
            </h2>

            {/* Desktop: table */}
            <div className="hidden sm:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100 dark:border-neutral-800">
                    <th className="pb-3 text-left font-medium text-neutral-500 dark:text-neutral-400">Date</th>
                    <th className="pb-3 text-left font-medium text-neutral-500 dark:text-neutral-400">Description</th>
                    <th className="pb-3 text-right font-medium text-neutral-500 dark:text-neutral-400">Amount</th>
                    <th className="pb-3 text-left font-medium text-neutral-500 dark:text-neutral-400 pl-4">Status</th>
                    <th className="pb-3 text-right font-medium text-neutral-500 dark:text-neutral-400">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-3 text-neutral-600 dark:text-neutral-400">{inv.date}</td>
                      <td className="py-3 text-neutral-900 dark:text-neutral-100 max-w-[200px] truncate">{inv.description}</td>
                      <td className="py-3 text-right font-medium tabular-nums text-neutral-900 dark:text-neutral-100">{inv.amount}</td>
                      <td className="py-3 pl-4">
                        <span className="inline-flex items-center gap-1.5 text-xs capitalize text-neutral-600 dark:text-neutral-300">
                          <span className={`h-1.5 w-1.5 rounded-full ${INVOICE_STATUS_COLOR[inv.status] ?? INVOICE_STATUS_COLOR.paid}`} />
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        {inv.pdfUrl ? (
                          <a href={inv.pdfUrl} target="_blank" rel="noopener noreferrer"
                            className="text-xs font-medium text-neutral-500 underline-offset-2 hover:text-neutral-800 hover:underline dark:text-neutral-400 dark:hover:text-neutral-200">
                            Download
                          </a>
                        ) : (
                          <span className="text-xs text-neutral-300 dark:text-neutral-600">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile: card list */}
            <div className="space-y-3 sm:hidden">
              {invoices.map((inv) => (
                <div key={inv.id} className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
                  {/* Row 1: Date + Amount */}
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-neutral-500 dark:text-neutral-400">{inv.date}</span>
                    <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-50">{inv.amount}</span>
                  </div>
                  {/* Row 2: Description + Status */}
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="truncate text-sm text-neutral-700 dark:text-neutral-200">{inv.description}</span>
                    <span className="shrink-0 inline-flex items-center gap-1.5 text-xs capitalize text-neutral-600 dark:text-neutral-300">
                      <span className={`h-1.5 w-1.5 rounded-full ${INVOICE_STATUS_COLOR[inv.status] ?? INVOICE_STATUS_COLOR.paid}`} />
                      {inv.status}
                    </span>
                  </div>
                  {/* Row 3: PDF link */}
                  {inv.pdfUrl && (
                    <div className="mt-2 flex justify-end">
                      <a href={inv.pdfUrl} target="_blank" rel="noopener noreferrer"
                        className="text-xs font-medium text-neutral-500 underline-offset-2 hover:text-neutral-800 hover:underline dark:text-neutral-400 dark:hover:text-neutral-200">
                        Download PDF
                      </a>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

      </main>
    </div>
  );
}
