"use client";

import { useActionState } from "react";
import Link from "next/link";
import { registerAction } from "./actions";
import { useT } from "@/lib/i18n";

function SpinnerIcon() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8V0C5.373 0 0 5.373 0 12h4Z" />
    </svg>
  );
}

export default function RegisterClientPage() {
  const t = useT();
  const [state, formAction, pending] = useActionState(registerAction, null);

  return (
    <div className="px-6 pb-8 pt-10 sm:p-0">

      <div className="mb-8">
        <h1 className="text-2xl font-medium tracking-tight text-content-primary">
          {t.auth.register.title}
        </h1>
        <p className="mt-1 text-sm text-content-secondary">
          {t.auth.register.subtitle}
        </p>
      </div>

      <form action={formAction} className="space-y-4">
        {state?.error && (
          <p className="w-full rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600 dark:bg-red-950 dark:text-red-400">
            {state.error}
          </p>
        )}

        <div>
          <label
            htmlFor="name"
            className="block text-sm font-medium text-content-secondary"
          >
            {t.auth.register.nameLabel}
          </label>
          <input
            id="name"
            name="name"
            type="text"
            autoComplete="name"
            required
            enterKeyHint="next"
            className="mt-1.5 block h-12 w-full rounded-lg border border-border bg-surface-input px-3 text-base text-content-primary placeholder-content-muted focus:border-content-muted focus:outline-none focus:ring-1 focus:ring-brand/40 sm:h-auto sm:py-2 sm:text-sm"
            placeholder={t.auth.register.namePlaceholder}
          />
        </div>

        <div>
          <label
            htmlFor="email"
            className="block text-sm font-medium text-content-secondary"
          >
            {t.auth.register.emailLabel}
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            inputMode="email"
            enterKeyHint="next"
            className="mt-1.5 block h-12 w-full rounded-lg border border-border bg-surface-input px-3 text-base text-content-primary placeholder-content-muted focus:border-content-muted focus:outline-none focus:ring-1 focus:ring-brand/40 sm:h-auto sm:py-2 sm:text-sm"
            placeholder={t.auth.register.emailPlaceholder}
          />
        </div>

        <div>
          <label
            htmlFor="password"
            className="block text-sm font-medium text-content-secondary"
          >
            {t.auth.register.passwordLabel}
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            enterKeyHint="done"
            className="mt-1.5 block h-12 w-full rounded-lg border border-border bg-surface-input px-3 text-base text-content-primary placeholder-content-muted focus:border-content-muted focus:outline-none focus:ring-1 focus:ring-brand/40 sm:h-auto sm:py-2 sm:text-sm"
            placeholder={t.auth.register.passwordPlaceholder}
          />
        </div>

        <button
          type="submit"
          disabled={pending}
          className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-neutral-900 px-4 text-base font-medium text-white transition-colors hover:bg-neutral-700 disabled:opacity-60 dark:bg-neutral-50 dark:text-neutral-900 dark:hover:bg-neutral-200 sm:h-auto sm:py-2.5 sm:text-sm"
        >
          {pending && <SpinnerIcon />}
          {pending ? t.auth.register.submitting : t.auth.register.submit}
        </button>
      </form>

      <div className="mt-6 flex min-h-[44px] items-center justify-center gap-1 text-sm text-content-muted">
        <span>{t.auth.register.hasAccount}</span>
        <Link
          href="/login"
          className="font-medium text-content-primary underline-offset-4 hover:underline"
        >
          {t.auth.register.signIn}
        </Link>
      </div>
    </div>
  );
}
