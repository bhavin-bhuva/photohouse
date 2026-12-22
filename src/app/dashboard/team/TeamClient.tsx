"use client";

import { useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/lib/i18n";
import { cancelInviteAction, createInviteAction, removeMemberAction } from "./actions";

type Member = { id: string; name: string | null; email: string; joined: string; role: "OWNER" | "MEMBER" };
type Invite = { id: string; email: string; expires: string };

export function TeamClient({ members, invites }: { members: Member[]; invites: Invite[] }) {
  const t = useT().team;
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [target, setTarget] = useState<Member | null>(null);
  const [pending, start] = useTransition();

  function run(action: () => Promise<{ error?: string; link?: string } | void>) {
    setError("");
    setCopied(false);
    setLink("");
    start(async () => {
      const result = await action();
      setError(result?.error ?? "");
      setLink(result?.link ?? "");
      setTarget(null);
    });
  }

  const panel =
    "space-y-4 rounded-2xl bg-white p-6 ring-1 ring-neutral-200 dark:bg-neutral-900 dark:ring-neutral-800";
  const button = "rounded-lg border border-neutral-300 px-4 py-2 text-sm disabled:opacity-50";
  const row = "flex items-center justify-between gap-3 py-2 text-sm break-all";
  return (
    <>
      <section className={panel}>
        <h2 className="font-medium">{t.invite}</h2>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const email = String(new FormData(event.currentTarget).get("email"));
            run(() => createInviteAction(email));
          }}
        >
          <input
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2"
            type="email"
            name="email"
            required
            maxLength={254}
            placeholder={t.email}
            aria-label={t.email}
          />
          <button className={button} disabled={pending} type="submit">
            {t.create}
          </button>
        </form>
        {link && (
          <div className="space-y-2 text-sm">
            <p>{t.note}</p>
            <input
              aria-label={t.create}
              className="w-full rounded-lg bg-neutral-100 p-2 dark:bg-neutral-800"
              readOnly
              value={link}
              onFocus={(e) => e.target.select()}
            />
            <button
              className={button}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  setCopied(true);
                } catch {
                  setError(t.copyFailed);
                }
              }}
            >
              {copied ? t.copied : t.copy}
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
      </section>
      {invites.length > 0 && (
        <section className={panel}>
          <h2 className="font-medium">{t.pending}</h2>
          {invites.map((invite) => (
            <div className={row} key={invite.id}>
              <div>
                {invite.email}
                <p className="text-neutral-500">
                  {t.expires} {invite.expires}
                </p>
              </div>
              <button
                className={button}
                disabled={pending}
                onClick={() => run(() => cancelInviteAction(invite.id))}
              >
                {t.cancel}
              </button>
            </div>
          ))}
        </section>
      )}
      <section className={panel}>
        <h2 className="font-medium">{t.members}</h2>
        {members.map((member) => (
          <div className={row} key={member.id}>
            <div>
              <strong>{member.name}</strong> · {member.role === "OWNER" ? t.owner : t.member}
              <p>{member.email}</p>
              <p className="text-neutral-500">
                {t.joined} {member.joined}
              </p>
            </div>
            {member.role === "MEMBER" && (
              <button className={button} disabled={pending} onClick={() => setTarget(member)}>
                {t.remove}
              </button>
            )}
          </div>
        ))}
      </section>
      {target &&
        createPortal(
          <dialog
            ref={(dialog) => {
              if (dialog && !dialog.open) dialog.showModal();
            }}
            className="m-auto max-w-sm space-y-4 rounded-2xl p-6 backdrop:bg-black/50 dark:bg-neutral-900 dark:text-white"
            aria-label={t.remove}
            onCancel={() => setTarget(null)}
          >
            <strong className="break-all">{target.email}</strong>
            <p>{t.confirm}</p>
            <div className="flex justify-end gap-3">
              <button className={button} disabled={pending} onClick={() => setTarget(null)}>
                {t.cancel}
              </button>
              <button
                className="rounded-lg bg-red-600 px-4 py-2 text-white"
                disabled={pending}
                onClick={() => run(() => removeMemberAction(target.id))}
              >
                {t.remove}
              </button>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
