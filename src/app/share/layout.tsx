import type { Viewport } from "next";
import { redirect } from "next/navigation";
import { isMaintenanceMode } from "@/lib/platform-settings";

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function ShareLayout({ children }: { children: React.ReactNode }) {
  if (await isMaintenanceMode()) {
    redirect("/maintenance");
  }
  return (
    <div
      className="pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
      style={{ backgroundColor: "var(--g-bg)" }}
    >
      {children}
    </div>
  );
}
