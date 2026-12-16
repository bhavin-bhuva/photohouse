import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { getCloudfrontSignedUrl, getCloudfrontPreviewUrl } from "@/lib/cloudfront";
import { Gallery } from "../Gallery";
import { PreviewWelcome } from "../PreviewWelcome";
import { GalleryRoot } from "@/components/gallery/GalleryRoot";
import { type ThemeKey, type CustomThemeInput } from "@/lib/gallery-theme";
import { getServerT } from "@/lib/i18n/server";
import { GalleryHero } from "@/components/gallery/GalleryHero";
import { hiddenGroupIds, isInGroups } from "@/lib/group-visibility";

function formatDate(date: Date) {
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatBytes(bytes: number) {
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export default async function PreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const [{ slug }, { token }] = await Promise.all([params, searchParams]);
  const t = await getServerT();

  // ── Auth: token OR photographer session ────────────────────────────────────

  let authorisedLinkId: string | null = null;

  if (token) {
    const previewToken = await db.previewToken.findFirst({
      where: {
        token,
        expiresAt: { gt: new Date() },
        sharedLink: { slug },
      },
      select: { sharedLinkId: true },
    });
    if (previewToken) authorisedLinkId = previewToken.sharedLinkId;
  }

  if (!authorisedLinkId) {
    const session = await getServerSession(authOptions);
    if (session) {
      const link = await db.sharedLink.findFirst({
        where: { slug, event: { userId: session.user.id } },
        select: { id: true },
      });
      if (link) authorisedLinkId = link.id;
    }
  }

  if (!authorisedLinkId) {
    redirect("/dashboard");
  }

  // ── Data fetch (mirrors share/[slug]/page.tsx) ─────────────────────────────

  const [link, linkExtraRows] = await Promise.all([
    db.sharedLink.findUnique({
      where: { slug },
      include: {
        event: {
          include: {
            // Only finished uploads: in-progress/failed ones have no file yet.
            photos: { where: { status: "READY" }, orderBy: { createdAt: "desc" } },
            photoGroups: {
              // All groups (not only non-empty ones): photoCount can lag, and hiding must not depend on it.
              orderBy: { sortOrder: "asc" },
              select: {
                id: true,
                name: true,
                color: true,
                photoCount: true,
                isVisible: true,
              },
            },
            user: { include: { subscription: true, studioProfile: true } },
          },
        },
      },
    }),
    db.$queryRaw<{
      defaultGridDensity: string;
      faceSearchEnabled: boolean;
      groupVisibilityOverrides: unknown;
      theme: string | null;
      welcomeEnabled: boolean;
      welcomeMessage: string | null;
      welcomeHeroPhotoId: string | null;
      introAnimation: string;
    }[]>`
      SELECT
        "defaultGridDensity",
        "faceSearchEnabled",
        "groupVisibilityOverrides",
        "theme",
        "welcomeEnabled",
        "welcomeMessage",
        "welcomeHeroPhotoId",
        "introAnimation"
      FROM "SharedLink"
      WHERE slug = ${slug}
    `,
  ]);

  if (!link) redirect("/dashboard");
  // A suspended photographer's galleries are unavailable, the preview included
  if (link.event.user.isSuspended) redirect("/dashboard");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const linkExtra = linkExtraRows[0] ?? {
    defaultGridDensity: "default",
    faceSearchEnabled: false,
    groupVisibilityOverrides: null,
    theme: null,
    welcomeEnabled: false,
    welcomeMessage: null,
    welcomeHeroPhotoId: null,
    introAnimation: "fade",
  };

  const { event } = link;
  const sp = event.user.studioProfile;
  const brandColor = sp?.brandColor ?? "#d99a4e";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const eventAny = event as any;
  const themeKey = (eventAny?.theme ?? linkExtra.theme ?? 'dark') as ThemeKey;
  const customInput = (eventAny?.customThemeData ?? null) as CustomThemeInput | null;
  const photographerPlan = event.user.subscription?.planTier ?? "FREE";
  const zipAllowed = photographerPlan !== "FREE";

  // Resolve group visibility: the preview shows exactly what the client sees.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const allGroups = (event as any).photoGroups as Array<{
    id: string;
    name: string;
    color: string | null;
    photoCount: number;
    isVisible: boolean;
  }>;
  const hidden = hiddenGroupIds(allGroups, linkExtra.groupVisibilityOverrides);
  const visibleGroups = allGroups.filter((g) => !hidden.includes(g.id) && g.photoCount > 0);
  const visiblePhotos = event.photos.filter((p) => !isInGroups(p.groupId, hidden));
  const totalSize = visiblePhotos.reduce((s, p) => s + p.size, 0);

  // Fetch signed URLs
  const [photos, coverUrl, logoUrl] = await Promise.all([
    Promise.all(
      visiblePhotos.map(async (photo) => ({
        id: photo.id,
        filename: photo.filename,
        size: photo.size,
        createdAt: photo.createdAt,
        width: photo.width ?? null,
        height: photo.height ?? null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        groupId: (photo as any).groupId ?? null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        exifCameraMake:   (photo as any).exifCameraMake   ?? null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        exifCameraModel:  (photo as any).exifCameraModel  ?? null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        exifFocalLength:  (photo as any).exifFocalLength  ?? null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        exifAperture:     (photo as any).exifAperture     ?? null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        exifShutterSpeed: (photo as any).exifShutterSpeed ?? null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        exifIso:          (photo as any).exifIso          ?? null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        exifShootDate:    (photo as any).exifShootDate    ?? null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        thumbnailUrl: (photo as any).thumbS3Key
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ? await getCloudfrontSignedUrl((photo as any).thumbS3Key)
          : await getCloudfrontPreviewUrl(photo.s3Key, 800),
        signedUrl: await getCloudfrontPreviewUrl(photo.s3Key, 1920),
      }))
    ),
    event.coverPhotoKey ? getCloudfrontSignedUrl(event.coverPhotoKey) : null,
    sp?.logoS3Key ? getCloudfrontSignedUrl(sp.logoS3Key) : null,
  ]);

  // Welcome screen hero photo
  let heroPhotoUrl: string | null = null;
  if (linkExtra.welcomeEnabled && linkExtra.welcomeHeroPhotoId) {
    const heroPhoto = await db.photo.findUnique({
      where: { id: linkExtra.welcomeHeroPhotoId },
      select: { s3Key: true, thumbS3Key: true },
    });
    if (heroPhoto) {
      heroPhotoUrl = heroPhoto.thumbS3Key
        ? (getCloudfrontSignedUrl(heroPhoto.thumbS3Key) ?? await getCloudfrontPreviewUrl(heroPhoto.s3Key, 1920))
        : await getCloudfrontPreviewUrl(heroPhoto.s3Key, 1920);
    }
  }

  // First 5 thumbnail URLs for filmstrip
  const filmstripPhotos = photos
    .slice(0, 5)
    .map((p) => p.thumbnailUrl)
    .filter((u): u is string => u !== null);


  return (
    <GalleryRoot
      slug={slug}
      photographerTheme={themeKey}
      customThemeInput={customInput}
      brandColor={sp?.brandColor ?? null}
      allowCustomerTheme={false}
    >
    <div style={{ paddingTop: 8 }}>
      {/* ── Preview strip (fixed, above everything) ── */}
      <div
        aria-hidden="true"
        className="fixed top-0 inset-x-0 z-[60]"
        style={{ height: 8, background: brandColor }}
      />

      {/* ── Welcome screen (fixed overlay, dismisses on continue) ── */}
      {linkExtra.welcomeEnabled && (
        <PreviewWelcome
          studioName={sp?.studioName ?? "PhotoHouse"}
          studioLogoUrl={logoUrl ?? undefined}
          welcomeMessage={linkExtra.welcomeMessage ?? undefined}
          heroPhotoUrl={heroPhotoUrl ?? undefined}
          brandColor={brandColor}
          theme={linkExtra.theme ?? "minimal"}
          introAnimation={linkExtra.introAnimation}
          filmstripPhotos={filmstripPhotos}
        />
      )}

      <GalleryHero
        coverUrl={coverUrl}
        brandColor={sp?.brandColor ?? null}
        logoUrl={logoUrl ?? null}
        studioName={sp?.studioName ?? null}
        title={event.name}
        date={formatDate(event.date)}
        photoCount={t.common.photoCount(visiblePhotos.length)}
        size={totalSize > 0 ? formatBytes(totalSize) : null}
        description={event.description ?? null}
      />


      {/* ── Gallery ── */}
      <main className="mx-auto max-w-6xl px-3 py-6 sm:px-6 sm:py-8">
        <Gallery
          photos={photos}
          slug={slug}
          sharedLinkId={link.id}
          zipAllowed={zipAllowed}
          faceSearchEnabled={false}
          downloadsEnabled={link.downloadsEnabled}
          zipDownloadEnabled={link.zipDownloadEnabled}
          selectionEnabled={link.selectionEnabled}
          groups={visibleGroups}
          eventName={event.name}
          brandColor={brandColor}
          serverDefaultDensity={(linkExtra.defaultGridDensity ?? "default") as string}
        />
      </main>

      <footer
        className="py-6 text-center"
        style={{ borderTop: "1px solid var(--theme-border)", color: "var(--theme-text-muted)" }}
      >
        <p className="text-xs">{t.app.tagline}</p>
      </footer>

      {/* ── Floating preview badge ── */}
      <div
        className="fixed bottom-4 right-4 z-[60] max-w-[240px] rounded-full px-4 py-2 text-xs font-medium text-white shadow-lg backdrop-blur-sm"
        style={{ background: "rgba(0,0,0,0.65)" }}
      >
        Preview Mode — Customers won&apos;t see this
      </div>
    </div>
    </GalleryRoot>
  );
}
