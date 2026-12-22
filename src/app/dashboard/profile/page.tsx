import { studioSeat } from "@/lib/studio-access";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { getCloudfrontSignedUrl } from "@/lib/cloudfront";
import { getServerT } from "@/lib/i18n/server";
import { PersonalInfoForm } from "./PersonalInfoForm";
import { StudioBrandingForm, WatermarkSettings } from "./StudioBrandingForm";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

export default async function ProfilePage() {
  const [t, session] = await Promise.all([getServerT(), getServerSession(authOptions)]);
  if (!session) redirect("/login");
  const isOwner = (await studioSeat(session.user.id))?.role === "OWNER";

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    include: { studioProfile: true },
  });
  if (!user) redirect("/api/auth/force-signout");

  const sp = user.studioProfile;
  const logoUrl = sp?.logoS3Key ? await getCloudfrontSignedUrl(sp.logoS3Key) : null;

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950">

      {/* ── Header ── */}
      <header className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-4 sm:px-6">
          <Link
            href="/dashboard"
            className="rounded-lg p-1.5 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
            aria-label={t.nav.backToDashboard}
          >
            <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M11.78 5.22a.75.75 0 0 1 0 1.06L8.06 10l3.72 3.72a.75.75 0 1 1-1.06 1.06l-4.25-4.25a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 0Z" clipRule="evenodd" />
            </svg>
          </Link>
          <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-50">
            {t.profile.title}
          </h1>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">

        {/* ── Two-column layout: personal info + studio branding ── */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">

          {/* Personal info */}
          <section className="overflow-hidden rounded-2xl bg-white p-6 ring-1 ring-neutral-200 dark:bg-neutral-900 dark:ring-neutral-800">
            <h2 className="mb-6 text-xs font-semibold text-neutral-400 dark:text-neutral-500">
              {t.profile.personalInfo.title}
            </h2>
            <PersonalInfoForm
              name={user.name ?? ""}
              email={user.email}
            />
          </section>

          {/* Studio branding */}
          {isOwner && <section className="overflow-hidden rounded-2xl bg-white p-6 ring-1 ring-neutral-200 dark:bg-neutral-900 dark:ring-neutral-800">
            <h2 className="mb-6 text-xs font-semibold text-neutral-400 dark:text-neutral-500">
              {t.profile.studio.title}
            </h2>
            <StudioBrandingForm
              profile={{
                studioName:        sp?.studioName        ?? "",
                tagline:           sp?.tagline           ?? null,
                website:           sp?.website           ?? null,
                phone:             sp?.phone             ?? null,
                address:           sp?.address           ?? null,
                brandColor:        sp?.brandColor        ?? null,
                logoUrl,
                watermarkEnabled:  sp?.watermarkEnabled  ?? false,
                watermarkPosition: sp?.watermarkPosition ?? "BOTTOM_RIGHT",
                watermarkOpacity:  sp?.watermarkOpacity  ?? 55,
              }}
            />
          </section>}
        </div>

        {/* ── Watermark settings — full width ── */}
        {isOwner && <section className="overflow-hidden rounded-2xl bg-white p-6 ring-1 ring-neutral-200 dark:bg-neutral-900 dark:ring-neutral-800">
          <h2 className="mb-6 text-xs font-semibold text-neutral-400 dark:text-neutral-500">
            {t.profile.watermark.title}
          </h2>
          <WatermarkSettings
            profile={{
              studioName:        sp?.studioName        ?? "",
              logoUrl,
              watermarkEnabled:  sp?.watermarkEnabled  ?? false,
              watermarkPosition: sp?.watermarkPosition ?? "BOTTOM_RIGHT",
              watermarkOpacity:  sp?.watermarkOpacity  ?? 55,
            }}
          />
        </section>}

        {/* ── Appearance ── */}
        <section id="appearance" className="overflow-hidden rounded-2xl bg-white p-6 ring-1 ring-neutral-200 dark:bg-neutral-900 dark:ring-neutral-800">
          <h2 className="mb-4 text-xs font-semibold text-neutral-400 dark:text-neutral-500">
            Appearance
          </h2>
          <p className="mb-4 text-sm text-neutral-500 dark:text-neutral-400">
            Choose how PhotoHouse looks to you.
          </p>
          <div className="flex items-center justify-between rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-950/50">
            <div>
              <p className="text-sm font-medium text-neutral-900 dark:text-neutral-50">Theme</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">Switch between light and dark mode</p>
            </div>
            <ThemeToggle />
          </div>
        </section>

      </main>
    </div>
  );
}
