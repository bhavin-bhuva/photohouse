"use client";

import { type PlanTier, PLAN_LABEL } from "@/lib/plans";
import { useState, useTransition } from "react";
import {
  searchPhotographerByEmailAction,
  overridePlanAction,
  type PhotographerSearchResult,
} from "./actions";

const PLAN_BADGE: Record<string, string> = {
  FREE:   "bg-neutral-100 text-neutral-700",
  PAY_AS_YOU_GO:    "bg-brand-100 text-brand-700",
};

export function ManualOverridePanel({
  planOptions,
}: {
  planOptions: { value: PlanTier; label: string; desc: string }[];
}) {
  const [email,        setEmail]       = useState("");
  const [searchErr,    setSearchErr]   = useState("");
  const [found,        setFound]       = useState<PhotographerSearchResult | null>(null);
  const [newPlan,      setNewPlan]     = useState<PlanTier>("FREE");
  const [note,         setNote]        = useState("");
  const [overrideErr,  setOverrideErr] = useState("");
  const [success,      setSuccess]     = useState(false);

  const [searching,  startSearch]   = useTransition();
  const [overriding, startOverride] = useTransition();

  function handleSearch() {
    if (!email.trim()) return;
    setSearchErr("");
    setFound(null);
    setSuccess(false);
    setOverrideErr("");

    startSearch(async () => {
      const res = await searchPhotographerByEmailAction(email);
      if (res.error) { setSearchErr(res.error); return; }
      setFound(res.result!);
      setNewPlan(res.result!.planTier);
    });
  }

  function handleOverride() {
    if (!found) return;
    setOverrideErr("");
    setSuccess(false);

    startOverride(async () => {
      const res = await overridePlanAction(found.id, newPlan, note);
      if (res.error) { setOverrideErr(res.error); return; }
      // Reflect the change locally
      setFound({ ...found, planTier: newPlan });
      setNote("");
      setSuccess(true);
    });
  }

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface-card shadow-sm">
      <div className="border-b border-neutral-100 bg-neutral-50 px-5 py-4">
        <h2 className="text-sm font-semibold text-neutral-900">Manual plan override</h2>
        <p className="mt-0.5 text-xs text-neutral-400">
          Change a photographer&apos;s plan directly, bypassing Stripe. Use for comps, refunds, or corrections.
          Every change is logged to the activity log with your note.
        </p>
      </div>

      <div className="p-5">
        {/* ── Search ── */}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-neutral-400">
              <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M10 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-7 9a7 7 0 1 1 14 0H3Z" clipRule="evenodd" />
              </svg>
            </span>
            <input
              type="email"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setFound(null); setSearchErr(""); setSuccess(false); }}
              onKeyDown={(e) => { if (e.key === "Enter") handleSearch(); }}
              placeholder="photographer@email.com"
              className="w-full rounded-lg border border-border bg-surface-input py-2 pl-9 pr-3 text-sm text-neutral-900 placeholder-neutral-400 focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
            />
          </div>
          <button
            onClick={handleSearch}
            disabled={searching || !email.trim()}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700 disabled:opacity-50"
          >
            {searching ? "Searching…" : "Search"}
          </button>
        </div>

        {searchErr && (
          <p className="mt-3 rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-600">{searchErr}</p>
        )}

        {/* ── Found user ── */}
        {found && (
          <div className="mt-4 space-y-4 rounded-xl border border-neutral-200 p-4">
            {/* User card */}
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-sm font-semibold text-neutral-600">
                {(found.name ?? found.email)[0].toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-neutral-900">{found.name ?? <span className="italic text-neutral-400">No name</span>}</p>
                <p className="truncate text-xs text-neutral-400">{found.email}</p>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${PLAN_BADGE[found.planTier]}`}>
                {PLAN_LABEL[found.planTier]}
              </span>
            </div>

            {/* Plan selector */}
            <div>
              <label className="block text-xs font-semibold text-neutral-400 mb-2">
                New plan
              </label>
              <div className="grid grid-cols-3 gap-2">
                {planOptions.map((p) => (
                  <label
                    key={p.value}
                    className={`flex cursor-pointer flex-col rounded-lg border px-3 py-2.5 transition-colors ${
                      newPlan === p.value
                        ? "border-brand-500 bg-brand-50"
                        : "border-neutral-200 hover:border-neutral-300"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="override-plan"
                        value={p.value}
                        checked={newPlan === p.value}
                        onChange={() => setNewPlan(p.value)}
                        className="accent-brand-600"
                      />
                      <span className="text-sm font-medium text-neutral-900">{p.label}</span>
                    </div>
                    <span className="mt-0.5 pl-5 text-[11px] text-neutral-400">{p.desc}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Note */}
            <div>
              <label className="block text-xs font-semibold text-neutral-400 mb-1.5">
                Reason / Note <span className="normal-case font-normal text-neutral-300">(saved in activity log)</span>
              </label>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder="e.g. Comping account for beta tester, refund issued, etc."
                className="block w-full resize-none rounded-lg border border-neutral-300 px-3 py-2 text-sm placeholder-neutral-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            {overrideErr && (
              <p className="rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-600">{overrideErr}</p>
            )}

            {success && (
              <p className="rounded-lg bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
                Plan updated to <strong>{PLAN_LABEL[newPlan]}</strong> successfully. Change logged to activity log.
              </p>
            )}

            <div className="flex items-center justify-between">
              <p className="text-xs text-neutral-400">
                Current plan: <strong className="text-neutral-600">{PLAN_LABEL[found.planTier]}</strong>
                {newPlan !== found.planTier && (
                  <> → <strong className="text-brand-700">{PLAN_LABEL[newPlan]}</strong></>
                )}
              </p>
              <button
                onClick={handleOverride}
                disabled={overriding || newPlan === found.planTier}
                className="rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 bg-neutral-900 text-white hover:bg-neutral-700 dark:bg-neutral-50 dark:text-neutral-900 dark:hover:bg-neutral-200"
              >
                {overriding ? "Applying…" : "Apply override"}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
