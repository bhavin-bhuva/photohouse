"use client";

import { useT } from "@/lib/i18n";

function Bone({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-lg bg-surface-overlay ${className}`} />;
}

export default function AdminLoading() {
  const t = useT();

  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{t.common.loading}</span>
      <div aria-hidden="true" className="space-y-6">
        <div className="space-y-2">
          <Bone className="h-7 w-56 max-w-full" />
          <Bone className="h-4 w-80 max-w-full" />
        </div>
        {[0, 1].map((index) => (
          <div key={index} className="space-y-4 rounded-2xl bg-white p-5 ring-1 ring-neutral-200">
            <Bone className="h-5 w-1/3" />
            <Bone className="h-4 w-full" />
            <Bone className="h-4 w-3/4" />
          </div>
        ))}
      </div>
    </div>
  );
}
