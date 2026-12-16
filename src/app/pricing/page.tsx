import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { getServerT } from "@/lib/i18n/server";
import { formatStorageSize } from "@/lib/storage";
import { createCheckoutSessionAction } from "./actions";
import type { PlanTier } from "@/generated/prisma/client";

// ─── Plan definitions ─────────────────────────────────────────────────────────

type PlanKey = "free" | "pro" | "studio";

interface Plan {
  key: PlanKey;
  tier: PlanTier;
  priceId: string | null;
  price: string;
  popular: boolean;
  events: string;
  storage: string;
  features: boolean[];
}

// Feature flags by tier: [galleries, expiry, zipDownload, support, manager]
const TIER_FEATURES: Record<PlanTier, boolean[]> = {
  FREE:   [true, true, true, false, false],
  PRO:    [true, true, true, true,  false],
  STUDIO: [true, true, true, true,  true ],
};

// ─── Icons ────────────────────────────────────────────────────────────────────

function CheckIcon() {
  return (
    <svg className="h-4 w-4 shrink-0 text-emerald-500" viewBox="0 0 20 20" fill="currentColor">
      <path fillRule="evenodd" d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z" clipRule="evenodd" />
    </svg>
  );
}

function MinusIcon() {
  return (
    <svg className="h-4 w-4 shrink-0 text-neutral-300 dark:text-neutral-600" viewBox="0 0 20 20" fill="currentColor">
      <path fillRule="evenodd" d="M4 10a.75.75 0 0 1 .75-.75h10.5a.75.75 0 0 1 0 1.5H4.75A.75.75 0 0 1 4 10Z" clipRule="evenodd" />
    </svg>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function PricingPage() {
  const t = await getServerT();
  const [session, dbPlans] = await Promise.all([
    getServerSession(authOptions),
    db.stripePlan.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { tier: true, stripePriceId: true, price: true, storageBytes: true, maxEvents: true, isPopular: true, displayName: true },
    }),
  ]);

  let currentTier: PlanTier = "FREE";
  if (session) {
    const sub = await db.subscription.findUnique({ where: { userId: session.user.id } });
    currentTier = sub?.planTier ?? "FREE";
  }

  // Build plan list fully from DB — create plans at /admin/plans
  const PLANS: Plan[] = dbPlans.map((p) => ({
    key: p.tier.toLowerCase() as PlanKey,
    tier: p.tier,
    priceId: p.stripePriceId === "free" ? null : p.stripePriceId,
    price: Number(p.price) === 0 ? "$0" : `$${Number(p.price).toFixed(0)}`,
    popular: p.isPopular,
    events: p.maxEvents != null ? String(p.maxEvents) : "Unlimited",
    storage: formatStorageSize(p.storageBytes),
    features: TIER_FEATURES[p.tier] ?? [true, true, true, false, false],
  }));

  const featureKeys = ["galleries", "expiry", "zipDownload", "support", "manager"] as const;

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950">

      {/* ── Nav ── */}
      <header className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-8">
          <Link href="/" className="flex items-center">
            <span className="text-base font-medium tracking-tight text-neutral-900 dark:text-neutral-50">{t.app.name}</span>
          </Link>
          <div className="flex items-center gap-3">
            {session ? (
              <Link
                href="/dashboard"
                className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-neutral-50 dark:text-neutral-900 dark:hover:bg-neutral-200"
              >
                {t.nav.dashboard}
              </Link>
            ) : (
              <>
                <Link href="/login" className="text-sm text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-50">
                  {t.nav.signIn}
                </Link>
                <Link
                  href="/register"
                  className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-neutral-50 dark:text-neutral-900 dark:hover:bg-neutral-200"
                >
                  {t.nav.getStarted}
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* ── Hero ── */}
      <div className="px-4 py-10 text-center sm:px-6 sm:py-16">
        <h1 className="text-3xl font-medium tracking-tight text-neutral-900 dark:text-neutral-50 sm:text-4xl">
          {t.pricing.title}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-base text-neutral-500 dark:text-neutral-400">
          {t.pricing.subtitle}
        </p>
      </div>

      {/* ── Plan cards ── */}
      <div className="mx-auto max-w-5xl px-4 pb-16 sm:px-6 sm:pb-24">
        {PLANS.length === 0 && (
          <p className="py-16 text-center text-neutral-400 dark:text-neutral-500">
            Plans are not published yet
          </p>
        )}
        <div className={`grid gap-4 sm:gap-6 ${PLANS.length === 1 ? "mx-auto max-w-sm" : PLANS.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"}`}>
          {PLANS.map((plan) => {
            const isCurrent = plan.tier === currentTier;
            const planMeta = t.pricing.plans[plan.key] ?? { name: plan.key, description: "" };

            return (
              <div
                key={plan.key}
                className={`relative flex flex-col rounded-xl border bg-white p-6 dark:bg-neutral-900 sm:p-8 ${
                  plan.popular
                    ? "border-neutral-900 dark:border-neutral-300"
                    : "border-neutral-200 dark:border-neutral-800"
                }`}
              >
                {/* Popular badge */}
                {plan.popular && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-md bg-brand px-2 py-0.5 text-xs font-medium text-neutral-950">
                    {t.pricing.mostPopular}
                  </span>
                )}

                {/* Plan name + description */}
                <div>
                  <h2 className="text-lg font-medium text-neutral-900 dark:text-neutral-50">
                    {planMeta.name}
                  </h2>
                  <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                    {planMeta.description}
                  </p>
                </div>

                {/* Price */}
                <div className="mt-6 flex items-baseline gap-1">
                  <span className="text-4xl font-medium tabular-nums tracking-tight text-neutral-900 dark:text-neutral-50">
                    {plan.price}
                  </span>
                  {plan.priceId && (
                    <span className="text-sm text-neutral-500 dark:text-neutral-400">
                      {t.pricing.monthly}
                    </span>
                  )}
                </div>

                {/* Features */}
                <ul className="mt-8 flex-1 space-y-3">
                  <li className="flex items-center gap-3 text-sm text-neutral-700 dark:text-neutral-300">
                    <CheckIcon />
                    {t.pricing.features.events(plan.events)}
                  </li>
                  <li className="flex items-center gap-3 text-sm text-neutral-700 dark:text-neutral-300">
                    <CheckIcon />
                    {t.pricing.features.storage(plan.storage)}
                  </li>
                  {featureKeys.map((fk, i) => (
                    <li key={fk} className="flex items-center gap-3 text-sm text-neutral-700 dark:text-neutral-300">
                      {plan.features[i] ? <CheckIcon /> : <MinusIcon />}
                      <span className={plan.features[i] ? "" : "text-neutral-400 dark:text-neutral-500"}>
                        {t.pricing.features[fk]}
                      </span>
                    </li>
                  ))}
                </ul>

                {/* CTA */}
                <div className="mt-8">
                  {isCurrent ? (
                    <div className="flex h-12 w-full items-center justify-center rounded-lg border border-neutral-200 text-sm font-medium text-neutral-500 dark:border-neutral-700 dark:text-neutral-400 sm:h-auto sm:py-2.5">
                      {t.pricing.currentPlan}
                    </div>
                  ) : plan.priceId === null ? (
                    // Free plan — not current (shouldn't happen once logged in, but handles logged-out state)
                    <Link
                      href="/register"
                      className="flex h-12 w-full items-center justify-center rounded-lg border border-neutral-300 text-sm font-medium text-neutral-900 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-50 dark:hover:bg-neutral-800 sm:h-auto sm:py-2.5"
                    >
                      {t.pricing.getStarted}
                    </Link>
                  ) : !session ? (
                    <Link
                      href="/login?callbackUrl=/pricing"
                      className={`flex h-12 w-full items-center justify-center rounded-lg text-sm font-medium transition-colors sm:h-auto sm:py-2.5 ${
                        plan.popular
                          ? "bg-neutral-900 text-white hover:bg-neutral-700 dark:bg-neutral-50 dark:text-neutral-900 dark:hover:bg-neutral-200"
                          : "border border-neutral-300 text-neutral-900 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-50 dark:hover:bg-neutral-800"
                      }`}
                    >
                      {t.pricing.upgrade(planMeta.name)}
                    </Link>
                  ) : (
                    <form action={createCheckoutSessionAction}>
                      <input type="hidden" name="priceId" value={plan.priceId} />
                      <button
                        type="submit"
                        className={`flex h-12 w-full items-center justify-center rounded-lg text-sm font-medium transition-colors sm:h-auto sm:py-2.5 ${
                          plan.popular
                            ? "bg-neutral-900 text-white hover:bg-neutral-700 dark:bg-neutral-50 dark:text-neutral-900 dark:hover:bg-neutral-200"
                            : "border border-neutral-300 text-neutral-900 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-50 dark:hover:bg-neutral-800"
                        }`}
                      >
                        {t.pricing.upgrade(planMeta.name)}
                      </button>
                    </form>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Plan note */}
        {PLANS.length > 0 && <p className="mt-10 text-center text-sm text-neutral-400 dark:text-neutral-500">
          {t.pricing.trialNote}
        </p>}
      </div>
    </div>
  );
}
