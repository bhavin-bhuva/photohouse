"use client";

import { useT } from "@/lib/i18n";
import { IconShield, ICON_SM, ICON_COLOR } from "@/components/ui/icons";

interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/**
 * Privacy disclosure + consent checkbox shown before a customer submits
 * a selfie for face search.  Parent controls the checked state so it can
 * gate the "Agree & Continue" / "Search" button.
 */
export function FacePrivacyNotice({ checked, onChange }: Props) {
  const { faceSearch: fs } = useT();

  return (
    <div className="space-y-3">
      {/* ── Disclosure box ── */}
      <div className="rounded-xl bg-neutral-50 p-4 dark:bg-neutral-900/60">
        <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-300">
          <IconShield size={ICON_SM} className={`${ICON_COLOR.primary} shrink-0`} aria-hidden="true" />
          {fs.privacyTitle}
        </p>
        <ul className="space-y-1.5 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
          <li className="flex items-start gap-1.5">
            <span className="mt-px shrink-0 text-neutral-400">•</span>
            {fs.privacyStoredItem}
          </li>
          <li className="flex items-start gap-1.5">
            <span className="mt-px shrink-0 text-neutral-400">•</span>
            {fs.privacyDurationItem}
          </li>
          <li className="flex items-start gap-1.5">
            <span className="mt-px shrink-0 text-neutral-400">•</span>
            {fs.privacyVisibilityItem}
          </li>
        </ul>
      </div>

      {/* ── Consent checkbox — 44px tap target ── */}
      <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          className="h-5 w-5 shrink-0 cursor-pointer accent-brand-600"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="select-none text-sm leading-snug text-neutral-600 dark:text-neutral-400">
          {fs.privacyCheckbox}
        </span>
      </label>
    </div>
  );
}
