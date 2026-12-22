import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { verifyShareToken } from "@/lib/share-token";
import { getCloudfrontSignedUrl, getCloudfrontPreviewUrl } from "@/lib/cloudfront";
import { PasswordForm } from "./PasswordForm";
import { PinForm } from "./PinForm";
import { Gallery } from "./Gallery";
import { getServerT } from "@/lib/i18n/server";
import { GalleryHero } from "@/components/gallery/GalleryHero";
import type { Translations } from "@/lib/i18n";
import { ShareWelcomeGate } from "./ShareWelcomeGate";
import { IconCalendar, IconLock, ICON_COLOR } from "@/components/ui/icons";
import { GalleryRoot } from "@/components/gallery/GalleryRoot";
import { ThemeSwitcher } from "@/components/gallery/ThemeSwitcher";
import { type ThemeKey, type CustomThemeInput } from "@/lib/gallery-theme";
import { pageMetadata } from "@/lib/seo";
import { getSharePreview } from "@/lib/share-preview";
import { hiddenGroupIds, isInGroups } from "@/lib/group-visibility";

// ─── Helpers ──────────────────────────────────────────────────────────────────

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

// ─── Expired state ────────────────────────────────────────────────────────────

function ExpiredPage({ eventName, t }: { eventName: string; t: Translations }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4" style={{ background: 'var(--g-bg, #09090b)' }}>
      <div className="max-w-sm text-center">
        <div className="flex justify-center"><IconCalendar size={32} className={ICON_COLOR.muted} aria-hidden="true" /></div>
        <h1 className="mt-4 text-lg font-semibold" style={{ color: 'var(--g-text, #f4f4f5)' }}>
          {t.sharePage.expiredTitle}
        </h1>
        <p className="mt-2 text-sm" style={{ color: 'var(--g-text-muted, #a1a1aa)' }}>
          {t.sharePage.expiredMessage(eventName)}
        </p>
      </div>
    </div>
  );
}

// ─── Link preview (WhatsApp, Facebook, …) ─────────────────────────────────────

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const [t, preview] = await Promise.all([getServerT(), getSharePreview(slug)]);
  if (!preview) return {};
  const { eventName, studioName, accessType, coverKey } = preview;
  return pageMetadata(
    `/share/${slug}`,
    studioName ? `${eventName} | ${studioName}` : eventName,
    { NONE: t.sharePage.openSubtitle, PIN: t.sharePage.pinSubtitle, PASSWORD: t.sharePage.passwordSubtitle }[accessType],
    coverKey ? `/api/share-image/${slug}` : undefined,
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function SharePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const t = await getServerT();

  const [link, linkPerLinkRows] = await Promise.all([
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
              select: { id: true, name: true, color: true, photoCount: true, isVisible: true },
            },
            user: {
              include: { studioProfile: true },
            },
          },
        },
      },
    }),
    // Only per-link fields — gallery customisation now lives on Event
    db.$queryRaw<{
      defaultGridDensity: string;
      faceSearchEnabled: boolean;
      groupVisibilityOverrides: unknown;
    }[]>`
      SELECT "defaultGridDensity", "faceSearchEnabled", "groupVisibilityOverrides"
      FROM "SharedLink" WHERE slug = ${slug}
    `,
  ]);

  const perLink = linkPerLinkRows[0] ?? {
    defaultGridDensity: "default",
    faceSearchEnabled: false,
    groupVisibilityOverrides: null,
  };

  // Gallery customisation comes from the event (event-level, applies to all links)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const eventAny = link?.event as any;
  const linkExtra = {
    defaultGridDensity: perLink.defaultGridDensity,
    faceSearchEnabled: perLink.faceSearchEnabled,
    groupVisibilityOverrides: perLink.groupVisibilityOverrides,
    theme: eventAny?.theme ?? null,
    customThemeData: (eventAny?.customThemeData ?? null) as CustomThemeInput | null,
    welcomeEnabled: eventAny?.welcomeEnabled ?? false,
    welcomeMessage: eventAny?.welcomeMessage ?? null,
    welcomeHeroPhotoId: eventAny?.welcomeHeroPhotoId ?? null,
    introAnimation: eventAny?.introAnimation ?? "fade",
    showPhotoCount: eventAny?.showPhotoCount ?? true,
    showEventDate: eventAny?.showEventDate ?? true,
    galleryTitle: eventAny?.galleryTitle ?? null,
  };

  if (!link) notFound();

  // Suspended photographer — show generic unavailable page, no details
  if (link.event.user.isSuspended) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4" style={{ background: 'var(--g-bg, #09090b)' }}>
        <div className="max-w-sm text-center">
          <div className="flex justify-center"><IconLock size={32} className={ICON_COLOR.primary} aria-hidden="true" /></div>
          <h1 className="mt-4 text-lg font-semibold" style={{ color: 'var(--g-text, #f4f4f5)' }}>
            This gallery is no longer available
          </h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--g-text-muted, #a1a1aa)' }}>
            This gallery is no longer accessible. Please contact the photographer directly.
          </p>
        </div>
      </div>
    );
  }

  if (link.expiresAt && new Date() > link.expiresAt) {
    return <ExpiredPage eventName={link.event.name} t={t} />;
  }

  // ── Access check ───────────────────────────────────────────────────────────

  const cookieStore = await cookies();
  const token = cookieStore.get(`share_${slug}`)?.value;
  const hasAccess = token ? verifyShareToken(slug, token) : false;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const accessType = ((link as any).accessType as string ?? "PASSWORD") as "PASSWORD" | "PIN" | "NONE";

  // Studio profile — needed for both the PIN gate and the gallery hero
  const sp = link.event.user.studioProfile;

  // Logo URL — computed early so PinForm can show studio branding before auth
  const logoUrl = sp?.logoS3Key ? await getCloudfrontSignedUrl(sp.logoS3Key) : null;

  // Theme — resolved before any early returns so all screens are themed
  const brandColor = sp?.brandColor ?? null;
  const themeKey = (linkExtra.theme ?? 'dark') as ThemeKey;
  const customInput = linkExtra.customThemeData;
  // Welcome screen hero photo — fetch before auth check so pre-auth screen is themed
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

  const welcomeGateProps = {
    slug,
    studioName: sp?.studioName ?? "PhotoHouse",
    studioLogoUrl: logoUrl ?? undefined,
    welcomeMessage: linkExtra.welcomeMessage ?? undefined,
    heroPhotoUrl: heroPhotoUrl ?? undefined,
    brandColor: brandColor ?? "#d99a4e",
    theme: linkExtra.theme ?? "minimal",
    introAnimation: linkExtra.introAnimation ?? "fade",
    filmstripPhotos: [] as string[],
  };

  if (!hasAccess) {
    // NONE: redirect to the grant route handler which sets the cookie
    // and redirects back here, so the user sees the gallery directly.
    if (accessType === "NONE") {
      redirect(`/api/share-grant/${slug}`);
    }

    // PIN: dedicated OTP entry screen
    if (accessType === "PIN") {
      return (
        <GalleryRoot
          slug={slug}
          photographerTheme={themeKey}
          customThemeInput={customInput}
          brandColor={brandColor}
          allowCustomerTheme={false}
        >
          {linkExtra.welcomeEnabled && <ShareWelcomeGate {...welcomeGateProps} />}
          <PinForm
            slug={slug}
            eventName={link.event.name}
            studioName={sp?.studioName ?? null}
            logoUrl={logoUrl}
          />
        </GalleryRoot>
      );
    }

    // PASSWORD: classic password form
    return (
      <GalleryRoot
        slug={slug}
        photographerTheme={themeKey}
        customThemeInput={customInput}
        brandColor={brandColor}
        allowCustomerTheme={false}
      >
        {linkExtra.welcomeEnabled && <ShareWelcomeGate {...welcomeGateProps} />}
        <PasswordForm
          slug={slug}
          eventName={link.event.name}
        />
      </GalleryRoot>
    );
  }

  // ── Authenticated gallery view ─────────────────────────────────────────────

  const { event } = link;

  // Resolve effective group visibility: per-link overrides take precedence over PhotoGroup.isVisible
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const allGroups = (event as any).photoGroups as Array<{ id: string; name: string; color: string | null; photoCount: number; isVisible: boolean }>;
  const hidden = hiddenGroupIds(allGroups, linkExtra.groupVisibilityOverrides);
  const visibleGroups = allGroups.filter((g) => !hidden.includes(g.id) && g.photoCount > 0);
  // Photos in hidden groups are not sent to the browser at all (not just left out of the tabs).
  const visiblePhotos = event.photos.filter((p) => !isInGroups(p.groupId, hidden));

  const totalSize = visiblePhotos.reduce((s, p) => s + p.size, 0);

  // Face search is available when:
  //   1. The shared link has faceSearchEnabled = true
  //   2. The event has faceIndexingEnabled = true
  //   3. At least one FaceCluster exists (i.e. indexing has completed)
  const linkFaceSearchEnabled: boolean = linkExtra.faceSearchEnabled ?? false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const eventFaceIndexingEnabled: boolean = (event as any).faceIndexingEnabled ?? false;
  let faceSearchEnabled = false;
  if (linkFaceSearchEnabled && eventFaceIndexingEnabled) {
    const clusterCount = await db.faceCluster.count({ where: { eventId: event.id } });
    faceSearchEnabled = clusterCount > 0;
  }

  const [photos, coverUrl] = await Promise.all([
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
          : await getCloudfrontPreviewUrl(photo.s3Key, 800), // fallback for pre-existing photos
        signedUrl: await getCloudfrontPreviewUrl(photo.s3Key, 1920),
      }))
    ),
    event.coverPhotoKey ? getCloudfrontSignedUrl(event.coverPhotoKey) : null,
  ]);

  // Build filmstripPhotos now that photos are signed and available
  const filmstripPhotos = photos
    .slice(0, 5)
    .map((p) => p.thumbnailUrl)
    .filter((u): u is string => u !== null);

  return (
    <GalleryRoot
      slug={slug}
      photographerTheme={themeKey}
      customThemeInput={customInput}
      brandColor={brandColor}
      allowCustomerTheme={true}
    >
      {/* Welcome screen overlay — sessionStorage tracks dismissal per slug */}
      {linkExtra.welcomeEnabled && (
        <ShareWelcomeGate {...welcomeGateProps} filmstripPhotos={filmstripPhotos} />
      )}

      <GalleryHero
        coverUrl={coverUrl}
        brandColor={brandColor ?? null}
        logoUrl={logoUrl ?? null}
        studioName={sp?.studioName ?? null}
        title={event.name}
        date={formatDate(event.date)}
        photoCount={t.common.photoCount(visiblePhotos.length)}
        size={totalSize > 0 ? formatBytes(totalSize) : null}
        description={event.description ?? null}
      />


      {/* Gallery */}
      <main className="mx-auto max-w-6xl px-3 py-6 sm:px-8 sm:py-8">
        <Gallery
          photos={photos}
          slug={slug}
          sharedLinkId={link.id}
          faceSearchEnabled={faceSearchEnabled}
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

      <ThemeSwitcher />
    </GalleryRoot>
  );
}
