import { eventAccess, studioSeat } from "@/lib/studio-access";
import { resolveEventLimit } from "@/lib/plans";
import { Logo } from "@/components/ui/Logo";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { redirect } from "next/navigation";
import { CreateEventModal } from "./CreateEventModal";
import { AccessDeniedToast } from "./AccessDeniedToast";
import { UserMenu } from "./UserMenu";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { StorageBanner } from "./StorageBanner";
import { getCloudfrontSignedUrl, getCloudfrontPreviewUrl } from "@/lib/cloudfront";
import Link from "next/link";
import { getServerT, getServerLocale } from "@/lib/i18n/server";
import { checkStorageLimit, formatBytes } from "@/lib/storage";
import { getEventLimits } from "@/lib/platform-settings";
import { IconCamera, ICON_COLOR } from "@/components/ui/icons";
import { ArrowRight } from "lucide-react";

// ─── Helpers ──────────────────────────────────────────────────────────────────


function formatDate(date: Date): string {
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; archived?: string }>;
}) {
  const { error, archived } = await searchParams;
  const showArchived = archived === "1";
  const [t, locale, session] = await Promise.all([
    getServerT(),
    getServerLocale(),
    getServerSession(authOptions),
  ]);
  if (!session) redirect("/login");
  const seat = await studioSeat(session.user.id);
  if (!seat) redirect("/api/auth/force-signout");

  const [user, studioEvents, eventLimits] = await Promise.all([
    db.user.findUnique({
      where: { id: seat.ownerId },
      include: {
        subscription: true,
      },
    }),
    db.event.findMany({
      where: eventAccess(session.user.id),
      orderBy: { date: "desc" },
      include: {
        _count: { select: { photos: { where: { status: "READY" } } } },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        sharedLinks: { select: { accessType: true, expiresAt: true } as any },
        photoGroups: {
          orderBy: { sortOrder: "asc" as const },
          select: { id: true, name: true, color: true },
        },
        // First frames: the card shows them as a contact strip when there is no cover
        photos: {
          where: { status: "READY" },
          orderBy: { createdAt: "asc" as const },
          take: 3,
          select: { id: true, s3Key: true, thumbS3Key: true },
        },
      },
    }),
    getEventLimits(),
  ]);

  if (!user) {
    redirect("/api/auth/force-signout");
  }

  const plan = user.subscription?.planTier ?? "FREE";
  const eventLimit = resolveEventLimit(plan, eventLimits, user.maxEventsOverride);

  const { used: storageUsed, limit: storageLimit, percentUsed: storagePercent, customStorageLimit } =
    await checkStorageLimit(seat.ownerId, 0);

  // Archived events still count toward the plan's event limit, but are hidden from the list
  const atEventLimit = eventLimit !== null && studioEvents.length >= eventLimit;
  const customEventLimit = plan !== "FREE" || user.maxEventsOverride !== null;
  const events = studioEvents.filter((e) => !e.isArchived);
  const archivedEvents = studioEvents.filter((e) => e.isArchived);
  const listedEvents = showArchived ? archivedEvents : events;

  // Count active shared links across all events
  const activeLinksCount = events.reduce((sum, e) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const links = (e as any).sharedLinks as Array<{ expiresAt: Date | null }> ?? [];
    return sum + links.filter(l => !l.expiresAt || new Date() <= new Date(l.expiresAt)).length;
  }, 0);

  const totalPhotos = events.reduce((s, e) => s + e._count.photos, 0);

  const coverUrls = new Map(
    await Promise.all(
      listedEvents.map(async (e) => [e.id, e.coverPhotoKey ? await getCloudfrontSignedUrl(e.coverPhotoKey) : null] as const)
    )
  );
  // Thumbnails only (derived 800 px JPEGs), never originals
  const frameUrls = new Map(
    await Promise.all(
      listedEvents.map(async (e) => [
        e.id,
        e.coverPhotoKey
          ? []
          : (await Promise.all(
              e.photos.map(async (p) =>
                p.thumbS3Key ? await getCloudfrontSignedUrl(p.thumbS3Key) : await getCloudfrontPreviewUrl(p.s3Key, 800)
              )
            )).filter((u): u is string => !!u),
      ] as const)
    )
  );

  const cullReviewCounts = plan !== "FREE" && events.length > 0
    ? await db.photoCullScore.groupBy({
        by: ["eventId"],
        where: {
          eventId: { in: events.map((e) => e.id) },
          autoSuggestion: "REVIEW",
          photographerOverride: false,
        },
        _count: { _all: true },
      })
    : [];
  const cullReviewMap = new Map(cullReviewCounts.map((r) => [r.eventId, r._count._all]));
  const totalCullReview = cullReviewCounts.reduce((s, r) => s + r._count._all, 0);
  const eventsWithReview = cullReviewCounts.filter((r) => r._count._all > 0).length;

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950">
      {error === "access_denied" && <AccessDeniedToast />}

      {/* ── Header (desktop only — mobile uses MobileNav in layout) ── */}
      <header className="sticky top-0 z-40 hidden border-b border-neutral-200 bg-white/90 backdrop-blur dark:border-white/[0.08] dark:bg-neutral-950/90 lg:block">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-8">
          <Logo />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <UserMenu
              isOwner={seat.role === "OWNER"}
              name={session.user.name ?? null}
              email={session.user.email ?? ""}
              locale={locale}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-8 sm:py-12">

        {/* ── Storage warning banner ── */}
        {storagePercent > 90 && <StorageBanner customStorageLimit={customStorageLimit} />}

        {/* ── New selections ── */}
        {events.some((e) => e.hasNewSelections) && (() => {
          const first = events.find((e) => e.hasNewSelections)!;
          return (
            <Notice
              href={`/dashboard/events/${first.id}/selections`}
              text={t.dashboard.newSelectionsBanner}
              action={t.dashboard.newSelectionsButton}
              accent
            />
          );
        })()}

        {/* ── Culling review ── */}
        {totalCullReview > 0 && (() => {
          const firstReviewEvent = events.find((e) => (cullReviewMap.get(e.id) ?? 0) > 0)!;
          return (
            <Notice
              href={`/dashboard/events/${firstReviewEvent.id}?tab=culling`}
              text={`${totalCullReview} ${totalCullReview === 1 ? "photo needs" : "photos need"} review${eventsWithReview > 1 ? ` across ${eventsWithReview} events` : ""}`}
              action="Review"
            />
          );
        })()}

        {/* ── Title row ── */}
        <div className="flex items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-medium tracking-tight text-neutral-900 dark:text-neutral-50 sm:text-[28px]">
              {t.dashboard.title}
            </h1>
            {seat.role === "OWNER" && <Link
              href="/dashboard/billing"
              className="mt-1 inline-block text-sm text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
            >
              {t.dashboard.planBadge(t.pricing.plans[plan === "FREE" ? "free" : "payg"].name)}
            </Link>}
          </div>
          <div className="flex items-center gap-4">
            {(showArchived || archivedEvents.length > 0) && (
              <Link
                href={showArchived ? "/dashboard" : "/dashboard?archived=1"}
                className="text-sm text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
              >
                {showArchived
                  ? t.dashboard.events.hideArchived
                  : t.dashboard.events.showArchived(archivedEvents.length)}
              </Link>
            )}
            {/* Desktop trigger — hidden on mobile (FAB used instead) */}
            <div className="hidden sm:block">
              <CreateEventModal atEventLimit={atEventLimit} customEventLimit={customEventLimit} />
            </div>
          </div>
        </div>

        {/* ── Figures: one quiet strip ── */}
        <dl className="grid grid-cols-2 overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-white/[0.08] dark:bg-neutral-900 lg:grid-cols-4">
          <Figure label={t.dashboard.stats.events}>
            {events.length}
            {eventLimit !== null && <span className="text-neutral-400 dark:text-neutral-500"> {t.dashboard.stats.ofLimit(eventLimit)}</span>}
            {atEventLimit && (
              <span className="ml-2 align-middle text-xs font-normal text-brand-700 dark:text-brand-300">
                {customEventLimit ? t.dashboard.upgrade.eventLimitTitle : t.dashboard.stats.atEventLimit}
              </span>
            )}
          </Figure>
          <Figure label={t.dashboard.stats.photos}>{totalPhotos.toLocaleString()}</Figure>
          <Figure label={t.dashboard.stats.links}>{activeLinksCount}</Figure>
          <Figure label={t.dashboard.stats.storage}>
            {formatBytes(storageUsed, storageLimit)}
            {storagePercent >= 80 && (
              <span className="mt-2 block h-1 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <span
                  className={`block h-full rounded-full ${storagePercent > 95 ? "bg-status-error" : "bg-brand"}`}
                  style={{ width: `${Math.min(storagePercent, 100)}%` }}
                />
              </span>
            )}
          </Figure>
        </dl>

        {/* ── Events ── */}
        {listedEvents.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-neutral-300 px-6 py-16 text-center dark:border-white/[0.12]">
            <IconCamera size={32} className={ICON_COLOR.muted} aria-hidden="true" />
            <p className="mt-4 text-base font-medium text-neutral-900 dark:text-neutral-100">
              {t.dashboard.events.empty}
            </p>
            <p className="mt-1 max-w-sm text-sm text-neutral-500 dark:text-neutral-400">
              {t.dashboard.events.emptySubtitle}
            </p>
            <div className="mt-6">
              <CreateEventModal atEventLimit={atEventLimit} customEventLimit={customEventLimit} emptyState />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {listedEvents.map((event) => {
              const coverUrl = coverUrls.get(event.id) ?? null;
              const frames = frameUrls.get(event.id) ?? [];
              const grps = event.photoGroups;
              const visibleGrps = grps.slice(0, 2);
              const extraGrps = grps.length - visibleGrps.length;
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const links = (event as any).sharedLinks as Array<{ accessType: string; expiresAt: Date | null }> ?? [];
              const activeTypes = [...new Set(
                links
                  .filter((l) => !l.expiresAt || new Date() <= new Date(l.expiresAt))
                  .map((l) => l.accessType)
              )];
              const review = cullReviewMap.get(event.id) ?? 0;

              return (
                <Link
                  key={event.id}
                  href={`/dashboard/events/${event.id}`}
                  className="group flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white transition-colors hover:border-neutral-300 dark:border-white/[0.08] dark:bg-neutral-900 dark:hover:border-white/[0.16]"
                >
                  {/* Cover, or the first frames as a contact strip */}
                  <div className="relative aspect-[3/2] w-full bg-neutral-100 dark:bg-neutral-950">
                    {coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={coverUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
                    ) : frames.length > 0 ? (
                      <div className="absolute inset-0 flex gap-0.5 bg-neutral-950">
                        {frames.map((u, i) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img key={i} src={u} alt="" className="h-full min-w-0 flex-1 object-cover" />
                        ))}
                      </div>
                    ) : (
                      <div className="absolute inset-3 flex items-end rounded-md border border-dashed border-neutral-300 p-3 dark:border-white/[0.12]">
                        <span className="font-mono text-[11px] text-neutral-400 dark:text-neutral-500">
                          {t.common.noPhotosYet}
                        </span>
                      </div>
                    )}
                    {event.hasNewSelections && (
                      <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-md bg-neutral-950/70 px-2 py-1 text-xs text-white backdrop-blur-sm">
                        <span className="h-1.5 w-1.5 rounded-full bg-brand" />
                        {t.dashboard.newSelectionsBadge}
                      </span>
                    )}
                  </div>

                  {/* Info */}
                  <div className="flex flex-1 flex-col gap-1 p-4">
                    <p className="truncate font-medium text-neutral-900 dark:text-neutral-50">{event.name}</p>
                    <p className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
                      <span>{formatDate(event.date)}</span>
                      {event._count.photos > 0 && (
                        <>
                          <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-600">·</span>
                          <span className="font-mono text-xs tabular-nums">
                            {t.dashboard.events.frameCount(event._count.photos)}
                          </span>
                        </>
                      )}
                    </p>

                    {(visibleGrps.length > 0 || activeTypes.length > 0 || review > 0) && (
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                        {visibleGrps.map((g) => (
                          <span key={g.id} className="inline-flex items-center gap-1.5">
                            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: g.color ?? "#8A8A8A" }} />
                            {g.name}
                          </span>
                        ))}
                        {extraGrps > 0 && <span>+{extraGrps}</span>}
                        {activeTypes.map((type) => (
                          <span key={type} className="inline-flex items-center rounded border border-neutral-200 px-1.5 py-px dark:border-white/[0.10]">
                            {type === "NONE"
                              ? t.shareModal.accessBadgeNone
                              : type === "PIN"
                              ? t.shareModal.accessBadgePin
                              : t.shareModal.accessBadgePassword}
                          </span>
                        ))}
                        {review > 0 && <span className="text-brand-700 dark:text-brand-300">{t.dashboard.events.toReview(review)}</span>}
                      </div>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </main>

      {/* ── FAB — mobile only, above bottom tab bar ── */}
      <div className="sm:hidden">
        <CreateEventModal atEventLimit={atEventLimit} customEventLimit={customEventLimit} fab />
      </div>
    </div>
  );
}

// ─── Pieces ───────────────────────────────────────────────────────────────────

function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-neutral-200 px-5 py-4 even:border-l dark:border-white/[0.08] lg:border-l lg:first:border-l-0 [&:nth-child(n+3)]:border-t lg:[&:nth-child(n+3)]:border-t-0">
      <dt className="text-xs text-neutral-500 dark:text-neutral-400">{label}</dt>
      <dd className="mt-1 text-xl font-medium tabular-nums text-neutral-900 dark:text-neutral-50">{children}</dd>
    </div>
  );
}

function Notice({ href, text, action, accent }: { href: string; text: string; action: string; accent?: boolean }) {
  return (
    <Link
      href={href}
      className="group flex items-center justify-between gap-4 rounded-xl border border-neutral-200 bg-white px-4 py-3 transition-colors hover:border-neutral-300 dark:border-white/[0.08] dark:bg-neutral-900 dark:hover:border-white/[0.16]"
    >
      <span className="flex items-center gap-3 text-sm text-neutral-700 dark:text-neutral-200">
        <span className={`h-2 w-2 shrink-0 rounded-full ${accent ? "bg-brand" : "bg-neutral-400"}`} />
        {text}
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-neutral-900 dark:text-neutral-50">
        {action}
        <ArrowRight size={16} strokeWidth={1.5} className="transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}
