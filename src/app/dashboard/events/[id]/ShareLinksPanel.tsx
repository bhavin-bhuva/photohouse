"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { SharedLinksSection } from "@/components/settings/SharedLinksSection";
import { useT } from "@/lib/i18n";

type Props = ComponentProps<typeof SharedLinksSection> & {
  triggerClassName: string;
  iconOnly?: boolean;
};

export default function ShareLinksPanel({ triggerClassName, iconOnly, ...props }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className={triggerClassName}
        aria-label={t.eventPage.shareButton}
        title={iconOnly ? t.eventPage.shareButton : undefined}
        onClick={() => setOpen(true)}
      >
        <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
          <path d="M13 4.5a2.5 2.5 0 1 1 .702 1.737L6.97 9.604a2.518 2.518 0 0 1 0 .792l6.733 3.367a2.5 2.5 0 1 1-.671 1.341l-6.733-3.367a2.5 2.5 0 1 1 0-3.474l6.733-3.366A2.52 2.52 0 0 1 13 4.5Z" />
        </svg>
        {!iconOnly && t.eventPage.shareButton}
      </button>
      {open && createPortal(
        <>
          <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div
            className="fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-white shadow-2xl dark:bg-neutral-950 sm:w-[480px]"
            role="dialog"
            aria-modal="true"
            aria-label={t.shareModal.title}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-neutral-200 px-6 py-4 dark:border-neutral-900">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-50">
                {t.shareModal.title}
              </h3>
              <button
                type="button"
                autoFocus
                aria-label={t.common.close_aria}
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-900 dark:hover:text-neutral-200"
              >
                <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                  <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
                </svg>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              <SharedLinksSection {...props} />
            </div>
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
