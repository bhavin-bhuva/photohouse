"use server";

import { eventAccess, studioSeat } from "@/lib/studio-access";
import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { deleteS3Object, deleteS3Objects } from "@/lib/s3";
import { previewKeyFor } from "@/lib/storage-keys";
import { deletePhotoRowsCounted, faceCropKeys, refreshFaceClusters } from "@/lib/photo-cleanup";
import { checkStorageLimit } from "@/lib/storage";
import { getCloudfrontPreviewUrl, getCloudfrontSignedUrl } from "@/lib/cloudfront";
import { createThumbnail } from "@/lib/thumbnail";
import { parseExifBuffer } from "@/lib/exif";
import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import {
  processEventPhotosFaces,
  processSinglePhotoFaces,
} from "@/lib/faceIndexing";
import { analyzePhotoForCulling, type CullingOptions } from "@/lib/cullingService";
import { clusterBursts } from "@/lib/cullClient";
import { bufferToEmbedding } from "@/lib/embedding";
import { getCullingLimits } from "@/lib/storage";
import type { Photo } from "@/generated/prisma/client";

export async function getPhotoLightboxUrl(
  photoId: string
): Promise<{ url: string | null } | { error: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const photo = await db.photo.findFirst({
    where: { id: photoId, event: eventAccess(session.user.id) },
    select: { s3Key: true },
  });
  if (!photo) return { error: "Photo not found." };

  const url = await getCloudfrontPreviewUrl(photo.s3Key, 1920);
  return { url };
}

export async function getStorageStatus(): Promise<
  { percentUsed: number; customStorageLimit: boolean; availableBytes: number } | { error: string }
> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized" };
  const seat = await studioSeat(session.user.id);
  if (!seat) return { error: "Unauthorized" };
  const { percentUsed, customStorageLimit, used, limit } = await checkStorageLimit(seat.ownerId, 0);
  return { percentUsed, customStorageLimit, availableBytes: Number(limit - used) };
}

export async function savePhotoRecord(
  eventId: string,
  s3Key: string,
  filename: string,
  size: number
): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };
  const seat = await studioSeat(session.user.id);
  if (!seat) return { error: "Unauthorized." };

  // Verify event belongs to this user before writing
  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: {
      id: true, cullingEnabled: true, autoCullOnUpload: true, cullingSensitivity: true,
      user: { select: { subscription: { select: { planTier: true } } } },
    },
  });
  if (!event) return { error: "Event not found." };

  // Generate thumbnail before the DB write so we can store the key atomically.
  // Best-effort: a failure here doesn't block the photo from being saved.
  let thumbS3Key: string | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let exifFields: ReturnType<typeof parseExifBuffer> = null;
  try {
    const result = await createThumbnail(s3Key);
    thumbS3Key = result.thumbKey;
    width = result.width;
    height = result.height;
    if (result.exifBuffer) {
      exifFields = parseExifBuffer(result.exifBuffer);
    }
  } catch (err) {
    console.error("[savePhotoRecord] Thumbnail generation failed:", (err as Error).message);
  }

  await db.$transaction([
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db.photo.create as any)({
      data: {
        eventId, s3Key, thumbS3Key, filename, size,
        width, height,
        exifCameraMake:   exifFields?.exifCameraMake   ?? null,
        exifCameraModel:  exifFields?.exifCameraModel  ?? null,
        exifFocalLength:  exifFields?.exifFocalLength  ?? null,
        exifAperture:     exifFields?.exifAperture     ?? null,
        exifShutterSpeed: exifFields?.exifShutterSpeed ?? null,
        exifIso:          exifFields?.exifIso          ?? null,
        exifShootDate:    exifFields?.exifShootDate    ?? null,
      },
    }),
    db.user.update({
      where: { id: seat.ownerId },
      data: { storageUsedBytes: { increment: BigInt(size) } },
    }),
  ]);

  revalidatePath(`/dashboard/events/${eventId}`);
  revalidatePath("/dashboard");

  // Fire culling pipeline — best-effort, never blocks upload response
  if (event.cullingEnabled && event.autoCullOnUpload && getCullingLimits(event.user.subscription?.planTier ?? "FREE").enabled) {
    const created = await db.photo.findFirst({
      where: { s3Key, eventId },
      select: { id: true, s3Key: true, thumbS3Key: true, eventId: true },
      orderBy: { createdAt: "desc" },
    });
    if (created) {
      const job = await getOrCreateCullingJob(eventId);
      analyzePhotoForCulling(created, job.id, { sensitivity: event.cullingSensitivity as CullingOptions["sensitivity"] })
        .then(() =>
          db.cullingJob.update({
            where: { id: job.id },
            data: { status: "DONE", completedAt: new Date() },
          }).catch(() => {})
        )
        .catch((err) => {
          console.error("[savePhotoRecord] Culling failed for photo:", created.id, err);
          db.cullingJob.update({
            where: { id: job.id },
            data: {
              status: "FAILED",
              errorMessage: err instanceof Error ? err.message : String(err),
              completedAt: new Date(),
            },
          }).catch(() => {});
        });
    }
  }

  return {};
}

export async function deletePhotoAction(
  photoId: string
): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };
  const seat = await studioSeat(session.user.id);
  if (!seat) return { error: "Unauthorized." };

  // Fetch photo + verify ownership via the event relationship
  const photo = await db.photo.findFirst({
    where: { id: photoId, event: eventAccess(session.user.id) },
    include: { event: { select: { id: true } } },
  });
  if (!photo) return { error: "Photo not found." };

  // Delete from S3 first — if this fails we don't remove the DB record
  const s3Result = await deleteS3Object(photo.s3Key);
  if (s3Result.error) return { error: s3Result.error };

  // Best-effort cleanup of derived files: thumbnail, preview and face crops (a cluster cover is one of
  // these crops). Their rows cascade with the photo, so this is the last chance to find the keys.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const thumbKey = (photo as any).thumbS3Key as string | null;
  // The original is already deleted: nothing here may throw before the row goes (a failed lookup only
  // means fewer crops removed). If the row delete below fails, the user's retry finishes the job.
  const [crops, cropsByPath] = await Promise.all([
    db.faceRecord.findMany({ where: { photoId }, select: { cropS3Key: true } }).catch(() => []),
    faceCropKeys(photo.event.id, [photoId]),
  ]);
  await deleteS3Objects([...new Set([
    ...(thumbKey ? [thumbKey] : []),
    previewKeyFor(photo.s3Key),
    ...crops.map((c) => c.cropS3Key),
    ...cropsByPath,
  ])]).catch(() => undefined);

  const { clusterIds } = await deletePhotoRowsCounted(seat.ownerId, { id: photoId });
  await refreshFaceClusters(clusterIds).catch((e) => console.error("[deletePhoto] cluster refresh:", e));

  revalidatePath(`/dashboard/events/${photo.event.id}`);
  revalidatePath("/dashboard");
  return {};
}

export async function bulkDeletePhotosAction(
  photoIds: string[]
): Promise<{ deleted: number; error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { deleted: 0, error: "Unauthorized." };
  const seat = await studioSeat(session.user.id);
  if (!seat) return { deleted: 0, error: "Unauthorized." };
  if (photoIds.length === 0) return { deleted: 0 };

  type PhotoRow = { id: string; s3Key: string; thumbS3Key?: string | null; size: number; status: string; event: { id: string } };
  // Verify ownership of all photos in a single query
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const photos = (await db.photo.findMany({
    where: { id: { in: photoIds }, event: eventAccess(session.user.id) },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    include: { event: { select: { id: true } } } as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  })) as unknown as PhotoRow[];

  if (photos.length === 0) return { deleted: 0 };

  const ids = photos.map((p) => p.id);
  // Face crops (cluster covers are among them) cascade with the photos: collect their keys first
  const crops = await db.faceRecord.findMany({ where: { photoId: { in: ids } }, select: { cropS3Key: true } });
  const byEvent = new Map<string, string[]>();
  for (const p of photos) byEvent.set(p.event.id, [...(byEvent.get(p.event.id) ?? []), p.id]);
  const cropsByPath = (await Promise.all([...byEvent].map(([e, pIds]) => faceCropKeys(e, pIds)))).flat();

  // Delete S3 objects — best-effort; orphaned objects are acceptable over blocking the delete
  const keys: string[] = [
    ...photos.flatMap((p) => [
      p.s3Key,
      ...(p.thumbS3Key ? [p.thumbS3Key] : []),
      previewKeyFor(p.s3Key),
    ]),
    ...crops.map((c) => c.cropS3Key),
    ...cropsByPath,
  ];
  if (keys.length > 0) await deleteS3Objects([...new Set(keys)]).catch(() => undefined);

  const { clusterIds } = await deletePhotoRowsCounted(seat.ownerId, { id: { in: ids } });
  await refreshFaceClusters(clusterIds).catch((e) => console.error("[bulkDeletePhotos] cluster refresh:", e));

  const eventIds = [...new Set(photos.map((p) => p.event.id))];
  for (const eId of eventIds) revalidatePath(`/dashboard/events/${eId}`);
  revalidatePath("/dashboard");

  return { deleted: photos.length };
}

// ─── Cover photo ──────────────────────────────────────────────────────────────

export async function setCoverPhotoAction(
  eventId: string,
  s3Key: string
): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };
  const seat = await studioSeat(session.user.id);
  if (!seat) return { error: "Unauthorized." };

  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!event) return { error: "Event not found." };

  // Only a cover uploaded for this event (getPresignedCoverUploadUrl's prefix): any other key would let a
  // photographer view another user's photo through the signed cover URL, and delete it with the event.
  const coverPrefix = `photographers/${seat.ownerId}/events/${eventId}/cover/`;
  if (!s3Key.startsWith(coverPrefix) || s3Key.includes("..")) return { error: "Invalid cover photo." };

  await db.event.update({
    where: { id: eventId },
    data: { coverPhotoKey: s3Key },
  });

  revalidatePath(`/dashboard/events/${eventId}`);
  revalidatePath("/dashboard");
  return {};
}

// ─── Shared links ─────────────────────────────────────────────────────────────

export interface GalleryOpts {
  theme?: string;
  welcomeEnabled?: boolean;
  welcomeMessage?: string;
  welcomeHeroPhotoId?: string | null;
  introAnimation?: string;
  galleryTitle?: string;
  gallerySubtitle?: string;
  showPhotoCount?: boolean;
  showEventDate?: boolean;
}

export async function createSharedLinkAction(
  eventId: string,
  accessType: "PASSWORD" | "PIN" | "NONE",
  credential: string | null,
  expiresAt: string | null,
  faceSearchEnabled = false,
  groupVisibilityOverrides: Record<string, boolean> | null = null,
  defaultGridDensity = "default",
  galleryOpts: GalleryOpts = {},
  permissions: { downloadsEnabled?: boolean; zipDownloadEnabled?: boolean; selectionEnabled?: boolean; showPinOnCard?: boolean; customCardMessage?: string } = {}
): Promise<{ slug?: string; id?: string; error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  if (accessType === "PASSWORD") {
    if (!credential || credential.length < 4)
      return { error: "Password must be at least 4 characters." };
  } else if (accessType === "PIN") {
    if (!credential || !/^\d{4}$/.test(credential))
      return { error: "PIN must be exactly 4 digits (0–9)." };
  }

  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!event) return { error: "Event not found." };

  const slug = randomBytes(8).toString("hex"); // 16-char hex, URL-safe

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any = {
    slug,
    accessType,
    eventId,
    expiresAt: expiresAt ? new Date(expiresAt) : null,
    faceSearchEnabled,
    defaultGridDensity,
    downloadsEnabled: permissions.downloadsEnabled ?? true,
    zipDownloadEnabled: permissions.zipDownloadEnabled ?? true,
    selectionEnabled: permissions.selectionEnabled ?? true,
    ...(permissions.showPinOnCard !== undefined && { showPinOnCard: permissions.showPinOnCard }),
    ...(permissions.customCardMessage !== undefined && { customCardMessage: permissions.customCardMessage }),
    ...(groupVisibilityOverrides && Object.keys(groupVisibilityOverrides).length > 0
      ? { groupVisibilityOverrides }
      : {}),
    // Gallery customisation
    ...(galleryOpts.theme            !== undefined && { theme: galleryOpts.theme }),
    ...(galleryOpts.welcomeEnabled   !== undefined && { welcomeEnabled: galleryOpts.welcomeEnabled }),
    ...(galleryOpts.welcomeMessage   !== undefined && { welcomeMessage: galleryOpts.welcomeMessage }),
    ...(galleryOpts.welcomeHeroPhotoId !== undefined && { welcomeHeroPhotoId: galleryOpts.welcomeHeroPhotoId }),
    ...(galleryOpts.introAnimation   !== undefined && { introAnimation: galleryOpts.introAnimation }),
    ...(galleryOpts.galleryTitle     !== undefined && { galleryTitle: galleryOpts.galleryTitle }),
    ...(galleryOpts.gallerySubtitle  !== undefined && { gallerySubtitle: galleryOpts.gallerySubtitle }),
    ...(galleryOpts.showPhotoCount   !== undefined && { showPhotoCount: galleryOpts.showPhotoCount }),
    ...(galleryOpts.showEventDate    !== undefined && { showEventDate: galleryOpts.showEventDate }),
  };

  if (accessType === "PASSWORD" && credential) {
    data.passwordHash = await bcrypt.hash(credential, 10);
  } else if (accessType === "PIN" && credential) {
    data.pin = await bcrypt.hash(credential, 10);
    data.pinPlain = credential;
  }

  const created = await db.sharedLink.create({ data, select: { id: true } });

  revalidatePath(`/dashboard/events/${eventId}`);
  return { slug, id: created.id };
}

export async function getSharedLinkPin(
  linkId: string
): Promise<{ pin?: string; error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const link = await db.sharedLink.findFirst({
    where: { id: linkId, event: eventAccess(session.user.id) },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    select: { pinPlain: true } as any,
  }) as { pinPlain: string | null } | null;

  if (!link) return { error: "Link not found." };
  if (!link.pinPlain) return { error: "PIN not available." };
  return { pin: link.pinPlain };
}

export async function revokeSharedLinkAction(
  linkId: string
): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const link = await db.sharedLink.findFirst({
    where: { id: linkId, event: eventAccess(session.user.id) },
    include: { event: { select: { id: true } } },
  });
  if (!link) return { error: "Link not found." };

  await db.sharedLink.delete({ where: { id: linkId } });
  if (link.qrCardBgS3Key) await deleteS3Object(link.qrCardBgS3Key);
  revalidatePath(`/dashboard/events/${link.event.id}`);
  return {};
}

// ─── People tab ───────────────────────────────────────────────────────────────

/** Enable face indexing for an event and kick off a full rescan of existing photos. */
export async function enableFaceIndexingAction(
  eventId: string
): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!event) return { error: "Event not found." };

  await db.event.update({
    where: { id: eventId },
    data: { faceIndexingEnabled: true },
  });

  const photoCount = await db.photo.count({ where: { eventId, status: "READY" } });

  if (photoCount > 0) {
    const job = await db.faceIndexingJob.create({
      data: { eventId, status: "PENDING", totalPhotos: photoCount },
      select: { id: true },
    });
    processEventPhotosFaces(eventId, job.id).catch((err: Error) =>
      console.error("[enableFaceIndexing] Background job failed:", err.message)
    );
  }

  revalidatePath(`/dashboard/events/${eventId}`);
  return {};
}

/** Kick off a full face rescan for an event. */
export async function startRescanAction(
  eventId: string
): Promise<{ jobId?: string; error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true, faceIndexingEnabled: true },
  });
  if (!event) return { error: "Event not found." };
  if (!event.faceIndexingEnabled) return { error: "Face indexing is not enabled." };

  // Prevent duplicate jobs
  const running = await db.faceIndexingJob.findFirst({
    where: { eventId, status: { in: ["PENDING", "RUNNING", "CLUSTERING"] } },
    select: { id: true },
  });
  if (running) return { error: "A scan is already in progress." };

  const photoCount = await db.photo.count({ where: { eventId, status: "READY" } });
  const job = await db.faceIndexingJob.create({
    data: { eventId, status: "PENDING", totalPhotos: photoCount },
    select: { id: true },
  });

  processEventPhotosFaces(eventId, job.id).catch((err: Error) =>
    console.error("[startRescan] Background job failed:", err.message)
  );

  return { jobId: job.id };
}

/** Poll the active indexing job for this event — lightweight, called every 3 s. */
export async function pollJobProgressAction(eventId: string): Promise<{
  job: {
    status: string;
    processedPhotos: number;
    totalPhotos: number;
    facesFound: number;
  } | null;
}> {
  const session = await getServerSession(authOptions);
  if (!session) return { job: null };

  // Verify ownership without throwing — polling must never break the UI
  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!event) return { job: null };

  const job = await db.faceIndexingJob.findFirst({
    where: { eventId, status: { in: ["PENDING", "RUNNING", "CLUSTERING"] } },
    orderBy: { createdAt: "desc" },
    select: { status: true, processedPhotos: true, totalPhotos: true, facesFound: true },
  });

  return { job: job ?? null };
}

/** Set or clear the label on a FaceCluster. */
export async function setClusterLabelAction(
  clusterId: string,
  label: string
): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const cluster = await db.faceCluster.findFirst({
    where: { id: clusterId, event: eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!cluster) return { error: "Cluster not found." };

  await db.faceCluster.update({
    where: { id: clusterId },
    data: { label: label.trim() || null },
  });
  return {};
}

/** Toggle the isHidden flag on a FaceCluster. */
export async function toggleClusterHiddenAction(
  clusterId: string
): Promise<{ isHidden?: boolean; error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const cluster = await db.faceCluster.findFirst({
    where: { id: clusterId, event: eventAccess(session.user.id) },
    select: { id: true, isHidden: true },
  });
  if (!cluster) return { error: "Cluster not found." };

  const updated = await db.faceCluster.update({
    where: { id: clusterId },
    data: { isHidden: !cluster.isHidden },
    select: { isHidden: true },
  });
  return { isHidden: updated.isHidden };
}

/** Return thumbnail-signed photos for a cluster (used by cluster photo modal). */
export async function getClusterPhotosAction(clusterId: string): Promise<{
  photos: (Photo & { thumbnailUrl: string | null })[];
  error?: string;
}> {
  const session = await getServerSession(authOptions);
  if (!session) return { photos: [], error: "Unauthorized." };

  const cluster = await db.faceCluster.findFirst({
    where: { id: clusterId, event: eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!cluster) return { photos: [], error: "Cluster not found." };

  // Get unique photos that have at least one face in this cluster, with all fields
  const faceRecords = await db.faceRecord.findMany({
    where: { faceClusterId: clusterId },
    select: {
      photo: {
        select: {
          id: true, s3Key: true, thumbS3Key: true, filename: true,
          size: true, status: true, width: true, height: true,
          createdAt: true, eventId: true,
        },
      },
    },
    distinct: ["photoId"],
    orderBy: { photo: { createdAt: "desc" } },
  });

  const photos = await Promise.all(
    faceRecords.map(async ({ photo }) => ({
      ...(photo as unknown as Photo),
      thumbnailUrl: photo.thumbS3Key
        ? await getCloudfrontSignedUrl(photo.thumbS3Key)
        : await getCloudfrontPreviewUrl(photo.s3Key, 800),
    }))
  );

  return { photos };
}

/** Index a single newly-uploaded photo (called from upload flow context). */
export async function indexSinglePhotoAction(
  photoId: string,
  eventId: string
): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const photo = await db.photo.findFirst({
    where: { id: photoId, event: eventAccess(session.user.id) },
    select: { id: true, s3Key: true, eventId: true },
  });
  if (!photo) return { error: "Photo not found." };

  const job = await db.faceIndexingJob.create({
    data: { eventId, status: "PENDING", totalPhotos: 1 },
    select: { id: true },
  });

  processSinglePhotoFaces(photo, job.id).catch((err: Error) =>
    console.error("[indexSinglePhoto] Failed:", err.message)
  );

  return {};
}

// ─── Delete all face data for an event ───────────────────────────────────────

/**
 * Permanently removes all face data for an event:
 *   • All FaceRecord rows (embeddings + crop S3 keys)
 *   • All FaceCluster rows (cover crops)
 *   • All FaceIndexingJob rows
 *   • S3 face-crop objects for the event (best-effort)
 *   • Resets faceIndexingEnabled → false and records faceDataDeletedAt
 *   • Disables faceSearchEnabled on all SharedLinks for this event
 */
export async function deleteEventFaceDataAction(
  eventId: string
): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!event) return { error: "Event not found." };

  // Collect S3 keys before deletion
  const [faceRecords, faceClusters, searchSessions] = await Promise.all([
    db.faceRecord.findMany({
      where: { eventId },
      select: { cropS3Key: true },
    }),
    db.faceCluster.findMany({
      where: { eventId },
      select: { coverCropS3Key: true },
    }),
    // Visitors' selfies: deleted now, and their sessions are expired (not deleted) below, so the hourly
    // cleanup cron removes the rows and retries any selfie this delete missed.
    db.faceSearchSession.findMany({
      where: { eventId },
      select: { selfieS3Key: true },
    }),
  ]);

  const s3Keys = [
    ...faceRecords.map((r) => r.cropS3Key),
    ...faceClusters.map((c) => c.coverCropS3Key),
    ...searchSessions.map((s) => s.selfieS3Key).filter((k): k is string => !!k),
  ];

  // Delete S3 objects best-effort (don't block DB cleanup on S3 errors)
  if (s3Keys.length > 0) {
    const { errors } = await deleteS3Objects(s3Keys);
    if (errors > 0) {
      console.error(`[deleteEventFaceData] ${errors} S3 delete errors for event ${eventId}`);
    }
  }

  // Delete all DB records and reset event flags in a transaction
  await db.$transaction([
    db.faceRecord.deleteMany({ where: { eventId } }),
    db.faceCluster.deleteMany({ where: { eventId } }),
    db.faceIndexingJob.deleteMany({ where: { eventId } }),
    db.faceSearchSession.updateMany({ where: { eventId }, data: { expiresAt: new Date() } }),
    // Disable face search on all shared links for this event
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db.sharedLink.updateMany as any)({
      where: { eventId },
      data: { faceSearchEnabled: false },
    }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db.event.update as any)({
      where: { id: eventId },
      data: {
        faceIndexingEnabled: false,
        faceDataDeletedAt: new Date(),
        lastClusteredAt: null,
      },
    }),
  ]);

  revalidatePath(`/dashboard/events/${eventId}`);
  return {};
}

// ─── Culling helpers (private) ────────────────────────────────────────────────

function chunk<T>(arr: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i += size) result.push(arr.slice(i, i + size));
  return result;
}

/**
 * Return an active (PENDING or RUNNING) AUTO culling job for the event,
 * creating one if none exists. Used by the per-photo upload trigger so that
 * photos uploaded in a burst share one job visible in the progress UI.
 */
async function getOrCreateCullingJob(eventId: string): Promise<{ id: string }> {
  const existing = await db.cullingJob.findFirst({
    where: { eventId, status: { in: ["PENDING", "RUNNING"] } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (existing) return existing;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (db.cullingJob.create as any)({
    data: { eventId, status: "PENDING", triggeredBy: "AUTO", totalPhotos: 1 },
    select: { id: true },
  }) as Promise<{ id: string }>;
}

/**
 * Cluster CLIP embeddings for an event, persist BurstCluster rows, link
 * PhotoCullScore rows, and mark burst duplicates as REVIEW.
 * Auto-suggestion is never overridden when photographerOverride = true.
 */
async function runBurstClustering(eventId: string, rejectDups = false): Promise<void> {
  const scores = await db.photoCullScore.findMany({
    where: { eventId, clipEmbedding: { not: null } },
    select: { photoId: true, clipEmbedding: true },
  });

  if (scores.length < 2) return;

  const photos = scores.map((s) => ({
    photo_id: s.photoId,
    embedding: bufferToEmbedding(Buffer.from(s.clipEmbedding!)),
  }));

  const result = await clusterBursts({ eventId, photos });
  if (result.burst_clusters.length === 0) return;

  // Clear stale burst data before writing fresh clusters
  await db.burstCluster.deleteMany({ where: { eventId } });
  await db.photoCullScore.updateMany({
    where: { eventId },
    data: { burstClusterId: null, isBestInBurst: false },
  });

  for (const cluster of result.burst_clusters) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const newCluster = await (db.burstCluster.create as any)({
      data: { eventId, photoCount: cluster.size, bestPhotoId: cluster.best_photo_id },
      select: { id: true },
    }) as { id: string };

    await db.photoCullScore.updateMany({
      where: { photoId: { in: cluster.photo_ids } },
      data: { burstClusterId: newCluster.id },
    });

    await db.photoCullScore.update({
      where: { photoId: cluster.best_photo_id },
      data: { isBestInBurst: true },
    });

    // Burst duplicates — tag as REVIEW (default) or hard-reject when rejectDups is on
    const duplicateIds = cluster.photo_ids.filter((id) => id !== cluster.best_photo_id);
    if (duplicateIds.length > 0) {
      if (rejectDups) {
        await db.photoCullScore.updateMany({
          where: { photoId: { in: duplicateIds }, photographerOverride: false },
          data: { cullStatus: "REJECT", photographerOverride: true, autoSuggestionReason: "Burst duplicate" },
        });
      } else {
        await db.photoCullScore.updateMany({
          where: { photoId: { in: duplicateIds }, photographerOverride: false },
          data: { autoSuggestion: "REVIEW", autoSuggestionReason: "Burst duplicate" },
        });
      }
    }
  }
}

async function runManualCullingJob(
  eventId: string,
  jobId: string,
  photos: { id: string; s3Key: string; thumbS3Key: string | null; eventId: string }[],
  options: CullingOptions & { rejectBurstDups?: boolean } = {}
): Promise<void> {
  const { rejectBurstDups = false, ...cullOpts } = options;
  try {
    await db.cullingJob.update({
      where: { id: jobId },
      data: { status: "RUNNING", startedAt: new Date() },
    });

    const batches = chunk(photos, 20);
    for (const batch of batches) {
      await Promise.all(
        batch.map((p) =>
          analyzePhotoForCulling(p, jobId, cullOpts).catch((err) =>
            console.error(`[culling] Photo ${p.id} failed:`, err)
          )
        )
      );
    }

    await runBurstClustering(eventId, rejectBurstDups);

    await db.$transaction([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (db.cullingJob.update as any)({
        where: { id: jobId },
        data: { status: "DONE", completedAt: new Date() },
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (db.event.update as any)({
        where: { id: eventId },
        data: { lastCulledAt: new Date() },
      }),
    ]);
  } catch (err) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (db.cullingJob.update as any)({
      where: { id: jobId },
      data: {
        status: "FAILED",
        errorMessage: err instanceof Error ? err.message : String(err),
        completedAt: new Date(),
      },
    });
  }
}

// ─── Culling server actions ───────────────────────────────────────────────────

/**
 * Kick off a full culling pass for an event.
 * Re-analyzes all photos that don't have a photographer-locked score.
 * Returns immediately with the jobId; the heavy work runs in the background.
 */
export async function triggerManualCulling(
  eventId: string
): Promise<{ jobId?: string; error?: string; limit?: number }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };
  const seat = await studioSeat(session.user.id);
  if (!seat) return { error: "Unauthorized." };

  const [event, subscription] = await Promise.all([
    db.event.findFirst({
      where: { id: eventId, ...eventAccess(session.user.id) },
      select: { id: true, cullingSensitivity: true, rejectBurstDups: true },
    }),
    db.subscription.findFirst({
      where: { userId: seat.ownerId },
      select: { planTier: true },
    }),
  ]);
  if (!event) return { error: "Event not found." };

  const tier = subscription?.planTier ?? "FREE";
  const limits = getCullingLimits(tier);
  if (!limits.enabled) {
    return { error: "PLAN_LIMIT", limit: 0 };
  }

  const running = await db.cullingJob.findFirst({
    where: { eventId, status: { in: ["PENDING", "RUNNING"] } },
    select: { id: true },
  });
  if (running) return { error: "A culling job is already in progress." };

  const photos = await db.photo.findMany({
    where: {
      eventId,
      status: "READY",
      OR: [
        { cullScore: null },
        { cullScore: { photographerOverride: false } },
      ],
    },
    select: { id: true, s3Key: true, thumbS3Key: true, eventId: true },
  });

  if (limits.maxPhotos !== Infinity && photos.length > limits.maxPhotos) {
    return { error: "PLAN_LIMIT", limit: limits.maxPhotos };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const job = await (db.cullingJob.create as any)({
    data: {
      eventId,
      status: "PENDING",
      totalPhotos: photos.length,
      triggeredBy: "MANUAL",
    },
    select: { id: true },
  }) as { id: string };

  const cullingOptions: CullingOptions & { rejectBurstDups?: boolean } = {
    sensitivity: event.cullingSensitivity as CullingOptions["sensitivity"],
    features: limits.features,
    rejectBurstDups: event.rejectBurstDups,
  };

  runManualCullingJob(eventId, job.id, photos, cullingOptions).catch((err: Error) =>
    console.error("[triggerManualCulling] Background job failed:", err.message)
  );

  return { jobId: job.id };
}

/** Update culling configuration for an event. */
export async function updateCullingSettings(
  eventId: string,
  settings: Partial<{
    cullingEnabled: boolean;
    autoCullOnUpload: boolean;
    cullingSensitivity: string;
    rejectBurstDups: boolean;
  }>
): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!event) return { error: "Event not found." };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (db.event.update as any)({
    where: { id: eventId },
    data: settings,
  });

  revalidatePath(`/dashboard/events/${eventId}`);
  return {};
}

/** Set photographer's explicit cull decision for a single photo. */
export async function setCullDecision(
  photoId: string,
  cullStatus: "KEEP" | "REJECT" | "UNSURE"
): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const photo = await db.photo.findFirst({
    where: { id: photoId, event: eventAccess(session.user.id) },
    select: { id: true, eventId: true },
  });
  if (!photo) return { error: "Photo not found." };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (db.photoCullScore.upsert as any)({
    where: { photoId },
    create: { photoId, eventId: photo.eventId, cullStatus, photographerOverride: true },
    update: { cullStatus, photographerOverride: true },
  });

  return {};
}

/**
 * Bulk-lock all AI-suggested photos for one suggestion type.
 * Only touches photos where photographerOverride is still false.
 */
export async function bulkApplyAutoSuggestions(
  eventId: string,
  autoSuggestion: "KEEP" | "REJECT"
): Promise<{ error?: string; updated?: number }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!event) return { error: "Event not found." };

  const result = await db.photoCullScore.updateMany({
    where: { eventId, autoSuggestion, photographerOverride: false },
    data: { cullStatus: autoSuggestion, photographerOverride: true },
  });

  return { updated: result.count };
}

/** Poll the latest culling job for an event — lightweight, used by frontend. */
export async function getCullingProgress(eventId: string): Promise<{
  job: {
    id: string;
    status: string;
    processedPhotos: number;
    totalPhotos: number;
    triggeredBy: string;
    startedAt: Date | null;
    completedAt: Date | null;
    errorMessage: string | null;
  } | null;
}> {
  const session = await getServerSession(authOptions);
  if (!session) return { job: null };

  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!event) return { job: null };

  const job = await db.cullingJob.findFirst({
    where: { eventId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      processedPhotos: true,
      totalPhotos: true,
      triggeredBy: true,
      startedAt: true,
      completedAt: true,
      errorMessage: true,
    },
  });

  return { job: job ?? null };
}
