import { startPaygCheckoutAction } from "../dashboard/billing/actions";
import { billingSettings } from "@/lib/billing";
import { Logo } from "@/components/ui/Logo";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { getServerT } from "@/lib/i18n/server";
import { formatStorageSize } from "@/lib/storage";
import { getEventLimits, getPlanStorageLimits, getSetting, SETTING_KEYS } from "@/lib/platform-settings";
import type { PlanTier } from "@/generated/prisma/client";
import { pageMetadata } from "@/lib/seo";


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

export async function generateMetadata() {
  const { title, description } = (await getServerT()).pricing.meta;
  return pageMetadata("/pricing", title, description);
}

export default async function PricingPage() {
  const t = await getServerT();
  const [session, events, storage, support, billing] = await Promise.all([
    getServerSession(authOptions),
    getEventLimits(),
    getPlanStorageLimits(),
    getSetting(SETTING_KEYS.SUPPORT_EMAIL),
    billingSettings(),
  ]);
  const email = support.trim();

  let currentTier: PlanTier = "FREE";
  if (session) {
    const sub = await db.subscription.findUnique({ where: { userId: session.user.id } });
    currentTier = sub?.planTier ?? "FREE";
  }

  const plans = [
    { key: "free", tier: "FREE" },
    { key: "payg", tier: "PAY_AS_YOU_GO" },
  ] as const;
  const featureKeys = ["galleries", "expiry", "zipDownload", "watermark", "themes", "faceSearch", "culling"] as const;

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950">

      {/* ── Nav ── */}
      <header className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-8">
          <Link href="/" className="flex items-center">
            <Logo />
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
        <div className="grid gap-6 md:grid-cols-2">
          {plans.map((plan) => {
            const isCurrent = session && plan.tier === currentTier;
            const planMeta = t.pricing.plans[plan.key];

            return (
              <div
                key={plan.key}
                className={`relative flex flex-col rounded-xl border bg-white p-6 dark:bg-neutral-900 sm:p-8 ${
                  plan.key === "payg"
                    ? "border-neutral-900 dark:border-neutral-300"
                    : "border-neutral-200 dark:border-neutral-800"
                }`}
              >

                {/* Plan name + description */}
                <div>
                  <h2 className="text-lg font-medium text-neutral-900 dark:text-neutral-50">
                    {planMeta.name}
                  </h2>
                  <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                    {planMeta.description}
                  </p>
                </div>


                {/* Features */}
                <ul className="mt-8 flex-1 space-y-3">
                  <li className="flex items-center gap-3 text-sm text-neutral-700 dark:text-neutral-300">
                    <CheckIcon />
                      {events[plan.tier] ? t.pricing.features.events(String(events[plan.tier])) : t.pricing.unlimited}
                  </li>
                  <li className="flex items-center gap-3 text-sm text-neutral-700 dark:text-neutral-300">
                    <CheckIcon />
                    {t.pricing.features.storage(formatStorageSize(storage[plan.tier]))}
                  </li>
                  {featureKeys.map((fk) => (
                    <li key={fk} className="flex items-center gap-3 text-sm text-neutral-700 dark:text-neutral-300">
                      {(fk !== "culling" || plan.key === "payg") ? <CheckIcon /> : <MinusIcon />}
                      <span className={(fk !== "culling" || plan.key === "payg") ? "" : "text-neutral-400 dark:text-neutral-500"}>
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
                  ) : !session ? (
                    <Link
                      href="/register"
                      className="flex h-12 w-full items-center justify-center rounded-lg border border-neutral-300 text-sm font-medium text-neutral-900 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-50 dark:hover:bg-neutral-800 sm:h-auto sm:py-2.5"
                    >
                      {t.pricing.getStarted}
                    </Link>
                  ) : plan.key === "payg" && billing.pricePerGbMinor ? (
                    <form action={startPaygCheckoutAction}>
                      <button className="w-full rounded-lg bg-brand-600 p-3 text-white">
                        {t.billing.addCard} · ₹{(billing.pricePerGbMinor / 100).toFixed(2)}/GB
                      </button>
                    </form>
                  ) : email ? (
                    <a className="block text-center underline" href={`mailto:${email}`}>{t.pricing.contact}</a>
                  ) : (
                    <p className="text-center">{t.pricing.contact}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Plan note */}
        <p className="mt-10 text-center text-sm text-neutral-400 dark:text-neutral-500">
          {t.pricing.trialNote}
        </p>
      </div>
    </div>
  );
}
