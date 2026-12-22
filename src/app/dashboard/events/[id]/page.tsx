import { eventAccess, studioSeat } from "@/lib/studio-access";
import ShareLinksPanel from "./ShareLinksPanel";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { getServerT } from "@/lib/i18n/server";
import { PhotoGrid, type GroupFilterOption } from "./PhotoGrid";
import { UploadModal, type GroupOption } from "./UploadModal";
import { CoverPhotoUpload } from "./CoverPhotoUpload";
import { PeopleTab, type ClusterCardData, type ActiveJobData } from "./PeopleTab";
import { CullingTab, type CullPhotoData, type BurstClusterData, type CullingJobData } from "./CullingTab";
import { EventMoreMenu } from "./EventMoreMenu";
import { getCloudfrontSignedUrl, getCloudfrontPreviewUrl } from "@/lib/cloudfront";

function formatDate(date: Date) {
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatBytes(bytes: number) {
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

const PAGE_SIZE = 50;

export default async function EventPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cursor?: string; tab?: string; group?: string }>;
}) {
  const [{ id }, { cursor, tab, group }] = await Promise.all([params, searchParams]);
  const activeTab = tab === "people" ? "people" : tab === "culling" ? "culling" : "photos";
  const [t, session] = await Promise.all([getServerT(), getServerSession(authOptions)]);
  if (!session) redirect("/login");
  const seat = await studioSeat(session.user.id);
  if (!seat) redirect("/api/auth/force-signout");

  const [event, pendingSelectionsCount, photos, totalSizeAgg, groups, ungroupedCount, clusters, activeJob, photosAnalyzed, subscription, linksRaw, studioProfile] =
    await Promise.all([
      db.event.findUnique({
        where: { id, ...eventAccess(session.user.id) },
        include: { _count: { select: { photos: { where: { status: "READY" } }, sharedLinks: true } } },
      }),
      db.photoSelection.count({
        where: { status: "PENDING", sharedLink: { eventId: id } },
      }),
      db.photo.findMany({
        where: { eventId: id, status: "READY" },
        orderBy: { createdAt: "desc" },
        take: PAGE_SIZE,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      }),
      db.photo.aggregate({
        where: { eventId: id, status: "READY" },
        _sum: { size: true },
      }),
      db.photoGroup.findMany({
        where: { eventId: id },
        orderBy: { sortOrder: "asc" },
        select: { id: true, name: true, color: true, isVisible: true, photoCount: true },
      }),
      db.photo.count({ where: { eventId: id, groupId: null, status: "READY" } }),
      // People tab — always fetch so tab switch is instant
      db.faceCluster.findMany({
        where: { eventId: id },
        orderBy: { photoCount: "desc" },
        select: {
          id: true,
          label: true,
          coverCropS3Key: true,
          photoCount: true,
          faceCount: true,
          isHidden: true,
        },
      }),
      db.faceIndexingJob.findFirst({
        where: { eventId: id, status: { in: ["PENDING", "RUNNING", "CLUSTERING"] } },
        orderBy: { createdAt: "desc" },
        select: { status: true, processedPhotos: true, totalPhotos: true, facesFound: true },
      }),
      db.faceRecord.groupBy({
        by: ["photoId"],
        where: { eventId: id },
      }).then((rows) => rows.length),
      db.subscription.findFirst({
        where: { userId: seat.ownerId },
        select: { planTier: true },
      }),
      db.sharedLink.findMany({
        where: { eventId: id },
        orderBy: { createdAt: "desc" as const },
        select: {
          id: true, slug: true, expiresAt: true, createdAt: true,
          accessType: true, faceSearchEnabled: true,
          showPinOnCard: true, customCardMessage: true, qrCardOrientation: true,
          qrCardBgColor: true, qrCardBgS3Key: true, qrCardBgBlur: true, qrCardBgOpacity: true,
          downloadsEnabled: true, zipDownloadEnabled: true, selectionEnabled: true,
        },
      }),
      db.studioProfile.findUnique({
        where: { userId: seat.ownerId },
        select: { brandColor: true, studioName: true, logoS3Key: true },
      }),
    ]);

  if (!event) notFound();

  const plan = subscription?.planTier ?? "FREE";

  const nextCursor = photos.length === PAGE_SIZE ? photos[photos.length - 1].id : null;
  const totalSizeBytes = totalSizeAgg._sum.size ?? 0;

  const [photosWithUrls, coverSignedUrl, clustersWithUrls] = await Promise.all([
    Promise.all(
      photos.map(async (photo) => ({
        ...photo,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        thumbnailUrl: (photo as any).thumbS3Key
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ? await getCloudfrontSignedUrl((photo as any).thumbS3Key)
          : await getCloudfrontPreviewUrl(photo.s3Key, 800),
      }))
    ),
    event.coverPhotoKey ? getCloudfrontSignedUrl(event.coverPhotoKey) : null,
    Promise.all(
      clusters.map(async (c): Promise<ClusterCardData> => ({
        id: c.id,
        label: c.label,
        coverCropUrl: getCloudfrontSignedUrl(c.coverCropS3Key) ?? "",
        photoCount: c.photoCount,
        faceCount: c.faceCount,
        isHidden: c.isHidden,
      }))
    ),
  ]);

  // Culling tab badge — cheap count regardless of active tab
  const cullReviewCount = await db.photoCullScore.count({
    where: { eventId: id, autoSuggestion: "REVIEW", photographerOverride: false },
  });

  // Culling tab data — only fetched when the tab is active
  let cullingTabData: { photos: CullPhotoData[]; burstClusters: BurstClusterData[]; job: CullingJobData } | null = null;
  if (activeTab === "culling") {
    const [rawPhotos, cullingJob, rawBursts] = await Promise.all([
      db.photo.findMany({
        where: { eventId: id, status: "READY" },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          s3Key: true,
          thumbS3Key: true,
          cullScore: {
            select: {
              cullStatus: true,
              autoSuggestion: true,
              autoSuggestionReason: true,
              sharpnessScore: true,
              blinkProbability: true,
              aestheticScore: true,
              facesDetected: true,
              burstClusterId: true,
              isBestInBurst: true,
              photographerOverride: true,
            },
          },
        },
      }),
      db.cullingJob.findFirst({
        where: { eventId: id },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, totalPhotos: true, processedPhotos: true, createdAt: true, completedAt: true },
      }),
      db.burstCluster.findMany({
        where: { eventId: id },
        orderBy: { photoCount: "desc" },
        take: 50,
        select: {
          id: true,
          photoCount: true,
          bestPhotoId: true,
          photos: {
            select: {
              photoId: true,
              isBestInBurst: true,
              photo: { select: { thumbS3Key: true, s3Key: true } },
            },
            take: 8,
          },
        },
      }),
    ]);

    const cullingPhotos: CullPhotoData[] = await Promise.all(
      rawPhotos.map(async (p) => ({
        id: p.id,
        thumbnailUrl:
          (p.thumbS3Key
            ? await getCloudfrontSignedUrl(p.thumbS3Key)
            : await getCloudfrontPreviewUrl(p.s3Key, 800)) ?? "",
        cullStatus: (p.cullScore?.cullStatus ?? "PENDING") as CullPhotoData["cullStatus"],
        autoSuggestion: (p.cullScore?.autoSuggestion ?? null) as CullPhotoData["autoSuggestion"],
        autoSuggestionReason: p.cullScore?.autoSuggestionReason ?? null,
        sharpnessScore: p.cullScore?.sharpnessScore ?? null,
        blinkProbability: p.cullScore?.blinkProbability ?? null,
        aestheticScore: p.cullScore?.aestheticScore ?? null,
        facesDetected: p.cullScore?.facesDetected ?? 0,
        burstClusterId: p.cullScore?.burstClusterId ?? null,
        isBestInBurst: p.cullScore?.isBestInBurst ?? false,
        photographerOverride: p.cullScore?.photographerOverride ?? false,
      }))
    );

    const cullingBursts: BurstClusterData[] = await Promise.all(
      rawBursts.map(async (c) => ({
        id: c.id,
        photoCount: c.photoCount,
        bestPhotoId: c.bestPhotoId,
        photos: await Promise.all(
          c.photos.map(async (cp) => ({
            id: cp.photoId,
            thumbnailUrl:
              (cp.photo.thumbS3Key
                ? await getCloudfrontSignedUrl(cp.photo.thumbS3Key)
                : await getCloudfrontPreviewUrl(cp.photo.s3Key, 800)) ?? "",
            isBestInBurst: cp.isBestInBurst,
          }))
        ),
      }))
    );

    cullingTabData = {
      photos: cullingPhotos,
      burstClusters: cullingBursts,
      job: cullingJob
        ? {
            id: cullingJob.id,
            status: cullingJob.status,
            totalPhotos: cullingJob.totalPhotos,
            processedPhotos: cullingJob.processedPhotos,
            createdAt: cullingJob.createdAt.toISOString(),
            completedAt: cullingJob.completedAt?.toISOString() ?? null,
          }
        : null,
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const faceIndexingEnabled = !!((event as any).faceIndexingEnabled as boolean | undefined);
  const shareProps = {
    eventId: id,
    initialLinks: linksRaw.map(({ qrCardBgS3Key, ...link }) => ({
      ...link,
      qrCardBgUrl: qrCardBgS3Key ? getCloudfrontSignedUrl(qrCardBgS3Key) : null,
    })),
    groups,
    plan,
    faceIndexingEnabled,
    faceIndexingDone: clusters.length > 0,
    peopleIndexed: clusters.length,
    eventTitle: event.name,
    studioLogoUrl: studioProfile?.logoS3Key ? getCloudfrontSignedUrl(studioProfile.logoS3Key) ?? undefined : undefined,
    studioName: studioProfile?.studioName ?? "PhotoHouse",
    brandColor: studioProfile?.brandColor ?? "#1a1a1a",
  };
  const totalFacesFound = clusters.reduce((s, c) => s + c.faceCount, 0);
  const activeJobData: ActiveJobData = activeJob
    ? { ...activeJob, status: activeJob.status as string }
    : null;

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950">

      {/* ── Top bar ── */}
      <header className="sticky top-0 z-40 border-b border-neutral-200 bg-white/90 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/90">

        {/* ── Desktop header (sm+) ── */}
        <div className="mx-auto hidden max-w-6xl px-6 py-4 sm:block">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Link
                href="/dashboard"
                className="shrink-0 rounded-lg p-1.5 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                aria-label={t.nav.backToDashboard}
              >
                <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M11.78 5.22a.75.75 0 0 1 0 1.06L8.06 10l3.72 3.72a.75.75 0 1 1-1.06 1.06l-4.25-4.25a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 0Z" clipRule="evenodd" />
                </svg>
              </Link>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-semibold text-neutral-900 dark:text-neutral-50">
                  {event.name}
                </h1>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="text-sm text-neutral-500 dark:text-neutral-400">{formatDate(event.date)}</span>
                  <span className="text-neutral-300 dark:text-neutral-600">·</span>
                  <span className="text-sm text-neutral-500 dark:text-neutral-400">{t.common.photoCount(event._count.photos)}</span>
                  {groups.length > 0 && (
                    <>
                      <span className="text-neutral-300 dark:text-neutral-600">·</span>
                      <span className="text-sm text-neutral-500 dark:text-neutral-400">{groups.length} {groups.length === 1 ? "group" : "groups"}</span>
                    </>
                  )}
                  {event._count.sharedLinks > 0 && (
                    <>
                      <span className="text-neutral-300 dark:text-neutral-600">·</span>
                      <span className="text-sm text-neutral-500 dark:text-neutral-400">{event._count.sharedLinks} {event._count.sharedLinks === 1 ? "link" : "links"}</span>
                    </>
                  )}
                  {totalSizeBytes > 0 && (
                    <>
                      <span className="text-neutral-300 dark:text-neutral-600">·</span>
                      <span className="text-sm text-neutral-500 dark:text-neutral-400">{formatBytes(totalSizeBytes)}</span>
                    </>
                  )}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <UploadModal
                eventId={id}
                groups={groups as GroupOption[]}
                triggerClassName="flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-white"
              />
              <ShareLinksPanel
                {...shareProps}
                triggerClassName="flex items-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
              />
              <Link
                href={`/dashboard/events/${id}/settings`}
                title="Event settings"
                aria-label="Event settings"
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-neutral-300 bg-white text-neutral-500 transition-colors hover:bg-neutral-50 hover:text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
              >
                <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M7.84 1.804A1 1 0 0 1 8.82 1h2.36a1 1 0 0 1 .98.804l.331 1.652a6.993 6.993 0 0 1 1.929 1.115l1.598-.54a1 1 0 0 1 1.186.447l1.18 2.044a1 1 0 0 1-.205 1.251l-1.267 1.113a7.047 7.047 0 0 1 0 2.228l1.267 1.113a1 1 0 0 1 .206 1.25l-1.18 2.045a1 1 0 0 1-1.187.447l-1.598-.54a6.993 6.993 0 0 1-1.929 1.115l-.33 1.652a1 1 0 0 1-.98.804H8.82a1 1 0 0 1-.98-.804l-.331-1.652a6.993 6.993 0 0 1-1.929-1.115l-1.598.54a1 1 0 0 1-1.186-.447l-1.18-2.044a1 1 0 0 1 .205-1.251l1.267-1.114a7.05 7.05 0 0 1 0-2.227L1.821 7.773a1 1 0 0 1-.206-1.25l1.18-2.045a1 1 0 0 1 1.187-.447l1.598.54A6.992 6.992 0 0 1 7.51 3.456l.33-1.652ZM10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" clipRule="evenodd" />
                </svg>
              </Link>
            </div>
          </div>
          {event.description && (
            <p className="mt-2 ml-9 text-sm text-neutral-500 dark:text-neutral-400">{event.description}</p>
          )}
        </div>

        {/* ── Mobile header (< sm) ── */}
        <div className="space-y-2 px-4 py-3 sm:hidden">
          {/* Row 1: Back + title */}
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href="/dashboard"
              className="shrink-0 rounded-lg p-1.5 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
              aria-label={t.nav.backToDashboard}
            >
              <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M11.78 5.22a.75.75 0 0 1 0 1.06L8.06 10l3.72 3.72a.75.75 0 1 1-1.06 1.06l-4.25-4.25a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 0Z" clipRule="evenodd" />
              </svg>
            </Link>
            <h1 className="min-w-0 truncate text-base font-semibold text-neutral-900 dark:text-neutral-50">
              {event.name}
            </h1>
          </div>

          {/* Row 2: Stats */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0 text-[13px] text-neutral-500 dark:text-neutral-400">
            <span>{t.common.photoCount(event._count.photos)}</span>
            {groups.length > 0 && (
              <>
                <span className="text-neutral-300 dark:text-neutral-600">·</span>
                <span>{groups.length} {groups.length === 1 ? "group" : "groups"}</span>
              </>
            )}
            {totalSizeBytes > 0 && (
              <>
                <span className="text-neutral-300 dark:text-neutral-600">·</span>
                <span>{formatBytes(totalSizeBytes)}</span>
              </>
            )}
          </div>

          {/* Row 3: Action buttons */}
          <div className="flex gap-2">
            <UploadModal
              eventId={id}
              groups={groups as GroupOption[]}
              triggerClassName="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-neutral-900 py-2.5 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-white"
            />
            <ShareLinksPanel
              {...shareProps}
              iconOnly
              triggerClassName="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-xl border border-neutral-300 bg-white text-neutral-500 transition-colors hover:bg-neutral-50 hover:text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
            />
            <Link
              href={`/dashboard/events/${id}/settings`}
              aria-label="Event settings"
              title="Event settings"
              className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-xl border border-neutral-300 bg-white text-neutral-500 transition-colors hover:bg-neutral-50 hover:text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
            >
              <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M7.84 1.804A1 1 0 0 1 8.82 1h2.36a1 1 0 0 1 .98.804l.331 1.652a6.993 6.993 0 0 1 1.929 1.115l1.598-.54a1 1 0 0 1 1.186.447l1.18 2.044a1 1 0 0 1-.205 1.251l-1.267 1.113a7.047 7.047 0 0 1 0 2.228l1.267 1.113a1 1 0 0 1 .206 1.25l-1.18 2.045a1 1 0 0 1-1.187.447l-1.598-.54a6.993 6.993 0 0 1-1.929 1.115l-.33 1.652a1 1 0 0 1-.98.804H8.82a1 1 0 0 1-.98-.804l-.331-1.652a6.993 6.993 0 0 1-1.929-1.115l-1.598.54a1 1 0 0 1-1.186-.447l-1.18-2.044a1 1 0 0 1 .205-1.251l1.267-1.114a7.05 7.05 0 0 1 0-2.227L1.821 7.773a1 1 0 0 1-.206-1.25l1.18-2.045a1 1 0 0 1 1.187-.447l1.598.54A6.992 6.992 0 0 1 7.51 3.456l.33-1.652ZM10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" clipRule="evenodd" />
              </svg>
            </Link>
            <EventMoreMenu eventId={id} pendingCount={pendingSelectionsCount} />
          </div>
        </div>

      </header>

      {/* ── Cover photo ── */}
      <CoverPhotoUpload eventId={id} currentCoverUrl={coverSignedUrl} />

      {/* ── Tab bar ── */}
      <div className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex max-w-6xl gap-1 px-3 sm:px-6">
          <Link
            href={`/dashboard/events/${id}${group ? `?group=${group}` : ""}`}
            className={`-mb-px flex min-h-[44px] items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors sm:px-4 sm:py-3 ${
              activeTab === "photos"
                ? "border-neutral-900 text-neutral-900 dark:border-neutral-100 dark:text-neutral-100"
                : "border-transparent text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
            }`}
          >
            {/* Camera icon — mobile only */}
            <svg className="h-4 w-4 shrink-0 sm:hidden" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 15.2A3.2 3.2 0 1 0 12 8.8a3.2 3.2 0 0 0 0 6.4Z" />
              <path d="M9 3 7.17 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.17L15 3H9Zm3 15a5 5 0 1 1 0-10 5 5 0 0 1 0 10Z" />
            </svg>
            <span className="hidden sm:inline">{t.eventPage.tabPhotos}</span>
            <span className="sr-only sm:hidden">{t.eventPage.tabPhotos}</span>
            <span className="hidden font-mono text-xs tabular-nums text-neutral-400 dark:text-neutral-500 sm:inline">
              {event._count.photos}
            </span>
          </Link>
          <Link
            href={`/dashboard/events/${id}?tab=people${group ? `&group=${group}` : ""}`}
            className={`-mb-px flex min-h-[44px] items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors sm:px-4 sm:py-3 ${
              activeTab === "people"
                ? "border-neutral-900 text-neutral-900 dark:border-neutral-100 dark:text-neutral-100"
                : "border-transparent text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
            }`}
          >
            {/* Person icon — mobile only */}
            <svg className="h-4 w-4 shrink-0 sm:hidden" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path fillRule="evenodd" d="M7.5 6a4.5 4.5 0 1 1 9 0 4.5 4.5 0 0 1-9 0ZM3.751 20.105a8.25 8.25 0 0 1 16.498 0 .75.75 0 0 1-.437.695A18.683 18.683 0 0 1 12 22.5c-2.786 0-5.433-.608-7.812-1.7a.75.75 0 0 1-.437-.695Z" clipRule="evenodd" />
            </svg>
            <span className="hidden sm:inline">{t.eventPage.tabPeople}</span>
            <span className="sr-only sm:hidden">{t.eventPage.tabPeople}</span>
            {clusters.length > 0 && (
              <span className="hidden font-mono text-xs tabular-nums text-neutral-400 dark:text-neutral-500 sm:inline">
                {clusters.length}
              </span>
            )}
          </Link>
          <Link
            href={`/dashboard/events/${id}?tab=culling`}
            className={`-mb-px flex min-h-[44px] items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors sm:px-4 sm:py-3 ${
              activeTab === "culling"
                ? "border-neutral-900 text-neutral-900 dark:border-neutral-100 dark:text-neutral-100"
                : "border-transparent text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
            }`}
          >
            {/* Scissors icon — mobile only */}
            <svg className="h-4 w-4 shrink-0 sm:hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" />
              <line x1="20" y1="4" x2="8.12" y2="15.88" /><line x1="14.47" y1="14.48" x2="20" y2="20" /><line x1="8.12" y1="8.12" x2="12" y2="12" />
            </svg>
            <span className="hidden sm:inline">Culling</span>
            <span className="sr-only sm:hidden">Culling</span>
            {cullReviewCount > 0 && (
              <span className="hidden rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-600 dark:bg-orange-950 dark:text-orange-400 sm:inline">
                {cullReviewCount}
              </span>
            )}
          </Link>
        </div>
      </div>

      {/* ── Main content ── */}
      <main className="mx-auto max-w-6xl px-3 py-4 sm:px-6 sm:py-8">
        {activeTab === "culling" ? (
          cullingTabData && (
            <CullingTab
              eventId={id}
              photos={cullingTabData.photos}
              burstClusters={cullingTabData.burstClusters}
              initialJob={cullingTabData.job}
              plan={plan}
              cullingSettings={{
                cullingEnabled: event.cullingEnabled,
                autoCullOnUpload: event.autoCullOnUpload,
                cullingSensitivity: event.cullingSensitivity,
                rejectBurstDups: event.rejectBurstDups,
              }}
            />
          )
        ) : activeTab === "people" ? (
          <PeopleTab
            eventId={id}
            faceIndexingEnabled={faceIndexingEnabled}
            clusters={clustersWithUrls}
            activeJob={activeJobData}
            totalPhotoCount={event._count.photos}
            stats={{
              people: clusters.length,
              photosAnalyzed: photosAnalyzed,
              facesFound: totalFacesFound,
            }}
          />
        ) : (
          <>
            <PhotoGrid
              photos={photosWithUrls}
              eventId={id}
              groups={groups as GroupFilterOption[]}
              ungroupedCount={ungroupedCount}
              totalPhotoCount={event._count.photos}
              initialGroupFilter={group ?? "all"}
            />
            {nextCursor && (
              <div className="mt-8 flex justify-center">
                <Link
                  href={`/dashboard/events/${id}?cursor=${nextCursor}`}
                  className="rounded-lg border border-neutral-300 bg-white px-5 py-2.5 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                  {t.eventPage.loadMore}
                </Link>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
