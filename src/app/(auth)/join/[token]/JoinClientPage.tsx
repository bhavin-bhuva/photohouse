"use client";

import { useActionState } from "react";
import { useT } from "@/lib/i18n";
import { joinStudioAction } from "./actions";

export function JoinClientPage({ token, email }: { token: string; email: string }) {
  const t = useT();
  const [state, submit, pending] = useActionState(
    (_state: { error: string } | null, data: FormData) => joinStudioAction(token, data),
    null,
  );
  const field = "mt-1 w-full rounded-lg border border-neutral-300 p-3";
  return (
    <form action={submit} className="grid gap-4">
      <label>
        {t.team.email}
        <input className={field} value={email} readOnly />
      </label>
      <label>
        {t.join.name}
        <input className={field} name="name" autoComplete="name" required />
      </label>
      <label>
        {t.join.password}
        <input
          className={field}
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </label>
      {state && (
        <p role="alert" className="text-red-600">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-neutral-900 p-3 text-white dark:bg-white dark:text-black"
      >
        {t.join.title}
      </button>
    </form>
  );
}
