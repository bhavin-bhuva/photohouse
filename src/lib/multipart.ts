"use server";

import { eventAccess, studioSeat } from "@/lib/studio-access";
import { getServerT } from "@/lib/i18n/server";
import {
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { checkStorageLimit, STALE_UPLOAD_MS } from "@/lib/storage";
import { createThumbnail } from "@/lib/thumbnail";
import { parseExifBuffer } from "@/lib/exif";
import { processSinglePhotoFaces } from "@/lib/faceIndexing";
import { createS3Client } from "@/lib/storage-client";

// ─── S3 client ────────────────────────────────────────────────────────────────

const s3 = createS3Client();

const BUCKET = process.env.S3_BUCKET!;

// ─── Types ────────────────────────────────────────────────────────────────────

export interface CompletedPart {
  PartNumber: number;
  ETag: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

class StorageLimitError extends Error {}
class GoneError extends Error {}

/** Photo.size is a Postgres int4: one file can be at most 2 GiB - 1 byte. */
const MAX_FILE_BYTES = 2_147_483_647;

function sanitizeFilename(filename: string): string {
  return filename
    .replace(/[/\\]/g, "")
    .replace(/\s+/g, "_")
    .toLowerCase();
}

// ─── 1. createMultipartUpload ─────────────────────────────────────────────────

export async function createMultipartUpload(
  eventId: string,
  filename: string,
  mimeType: string,
  fileSize: number,
  groupId: string | null = null
): Promise<
  | { uploadId: string; s3Key: string; photoId: string }
  | { error: string }
> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };
  const seat = await studioSeat(session.user.id);
  if (!seat) return { error: "Unauthorized." };


  // Verify the event belongs to this user
  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!event) return { error: "Event not found." };
  if (!Number.isSafeInteger(fileSize) || fileSize <= 0 || fileSize > MAX_FILE_BYTES) return { error: "Invalid file size." };

  // Check storage capacity before allocating anything in S3 (the size is the browser's claim: it only
  // reserves space; completeMultipartUpload checks the real size of the stored object)
  const { allowed, overdue } = await checkStorageLimit(seat.ownerId, fileSize);
  if (overdue) return { error: (await getServerT()).billing.paymentOverdue };
  if (!allowed) return { error: "Storage limit reached." };

  const safeName = sanitizeFilename(filename);
  const s3Key = `photographers/${seat.ownerId}/events/${eventId}/${crypto.randomUUID()}-${safeName}`;

  // Initiate the S3 multipart upload
  const { UploadId: uploadId } = await s3.send(
    new CreateMultipartUploadCommand({
      Bucket: BUCKET,
      Key: s3Key,
      ContentType: mimeType,
    })
  );

  if (!uploadId) return { error: "S3 did not return an UploadId." };

  // Create the Photo row immediately so we can track the in-progress upload.
  // status defaults to UPLOADING; size is stored upfront for storage quota displays.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const photo = await (db.photo.create as any)({
    data: {
      eventId,
      s3Key,
      filename,
      size: fileSize,
      status: "UPLOADING",
      groupId: groupId ?? null,
    },
    select: { id: true },
  });

  return { uploadId, s3Key, photoId: photo.id };
}

// ─── 2. getChunkPresignedUrl ──────────────────────────────────────────────────

export async function getChunkPresignedUrl(
  s3Key: string,
  uploadId: string,
  partNumber: number
): Promise<{ presignedUrl: string } | { error: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };
  const seat = await studioSeat(session.user.id);
  if (!seat) return { error: "Unauthorized." };

  // Verify the key belongs to the authenticated user by checking the path prefix.
  // Key format: photographers/{userId}/events/{eventId}/...
  const expectedPrefix = `photographers/${seat.ownerId}/`;
  if (!s3Key.startsWith(expectedPrefix)) return { error: "Forbidden." };

  const presignedUrl = await getSignedUrl(
    s3,
    new UploadPartCommand({
      Bucket: BUCKET,
      Key: s3Key,
      UploadId: uploadId,
      PartNumber: partNumber,
    }),
    { expiresIn: 3600 } // 1 hour
  );

  return { presignedUrl };
}

// ─── 3. completeMultipartUpload ───────────────────────────────────────────────

export async function completeMultipartUpload(
  s3Key: string,
  uploadId: string,
  parts: CompletedPart[],
  photoId: string,
  fileSize: number,
  width: number | null,
  height: number | null,
  lastModified: number | null = null
): Promise<{ success: true; photoId: string } | { error: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };
  const seat = await studioSeat(session.user.id);
  if (!seat) return { error: "Unauthorized." };

  // Verify the photo belongs to the authenticated user.
  // Also fetch eventId, groupId, and faceIndexingEnabled so we can trigger
  // group count update and face indexing below.
  const photo = await db.photo.findFirst({
    where: { id: photoId, event: eventAccess(session.user.id) },
    select: {
      id: true,
      status: true,
      createdAt: true,
      s3Key: true,
      size: true,
      eventId: true,
      groupId: true,
      event: { select: { faceIndexingEnabled: true, autoGroupByDate: true } },
    },
  });
  if (!photo) return { error: "Photo not found." };
  // A retry after a lost response: the first call already finished this photo
  if (photo.status === "READY") return { success: true, photoId };
  if (photo.status !== "UPLOADING") return { error: "Photo not found." };
  // Older than a day: its reservation has lapsed and the stale-upload cron may be removing it right now,
  // so it is not assembled (the client starts the file again).
  if (photo.createdAt.getTime() < Date.now() - STALE_UPLOAD_MS) return { error: "Upload expired. Please upload the file again." };
  // The key and size the browser sends are not trusted: the photo row's key is used, and the size is
  // read from storage once the object exists.
  void s3Key; void fileSize;
  const key = photo.s3Key;

  // Tell S3 the upload is finished — it will assemble the parts into the final object.
  // On a retry the upload may already be assembled (the first call failed after this step): then the
  // upload id is gone but the object exists, and completion carries on.
  try {
    await s3.send(
      new CompleteMultipartUploadCommand({
        Bucket: BUCKET,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: parts.map((p) => ({ PartNumber: p.PartNumber, ETag: p.ETag })),
        },
      })
    );
  } catch (err) {
    if ((err as { name?: string }).name !== "NoSuchUpload") throw err;
    await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key })).catch(() => { throw err; });
  }

  // From here the object exists. Over the limit or invalid: the object and the row are removed. Any other
  // error (a timeout, a lost connection) leaves the row UPLOADING for the client's retry; if nobody
  // retries, the stale-upload cron deletes the row and its object after 24 h.
  const dimension = (v: unknown) =>
    Number.isSafeInteger(v) && (v as number) > 0 && (v as number) <= 100_000 ? (v as number) : undefined;
  let realSize = 0;
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    realSize = Number(head.ContentLength ?? 0);
    if (!(realSize > 0 && realSize <= MAX_FILE_BYTES)) throw new StorageLimitError();

    // Check and count in one transaction holding a lock on the user's row: uploads finished at the same
    // moment run one after another, and each sees the others' real sizes.
    const done = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${seat.ownerId} FOR UPDATE`;
      const [user, others] = await Promise.all([
        tx.user.findUniqueOrThrow({ where: { id: seat.ownerId }, select: { storageLimit: true, storageLimitOverride: true } }),
        // Same total as checkStorageLimit, without this photo (its real size is added instead)
        tx.photo.aggregate({
          where: {
            event: { userId: seat.ownerId },
            id: { not: photoId },
            OR: [
              { status: "READY" },
              { status: "UPLOADING", createdAt: { gte: new Date(Date.now() - STALE_UPLOAD_MS) } },
            ],
          },
          _sum: { size: true },
        }),
      ]);
      if (BigInt(others._sum.size ?? 0) + BigInt(realSize) > (user.storageLimitOverride ?? user.storageLimit)) throw new StorageLimitError();

      // Mark the photo as ready — only once, so a repeated call cannot count the storage twice
      const { count } = await tx.photo.updateMany({
        where: { id: photoId, status: "UPLOADING" },
        data: { status: "READY", size: realSize, width: dimension(width), height: dimension(height) },
      });
      if (count === 0) {
        // Finished by a parallel call (success), or removed meanwhile (failure)
        const now = await tx.photo.findUnique({ where: { id: photoId }, select: { status: true } });
        if (now?.status === "READY") return false;
        throw new GoneError();
      }
      await tx.user.update({
        where: { id: seat.ownerId },
        data: { storageUsedBytes: { increment: BigInt(realSize) } },
      });
      return true;
    }, { maxWait: 15_000, timeout: 30_000 });
    // false: a parallel call finished it first
    if (!done) return { success: true, photoId };
  } catch (err) {
    if (err instanceof GoneError) return { error: "Photo not found." };
    if (!(err instanceof StorageLimitError)) throw err;
    // Only if the row is still unfinished: a parallel call may have completed this photo meanwhile.
    const { count } = await db.photo
      .deleteMany({ where: { id: photoId, status: "UPLOADING" } })
      .catch(() => ({ count: 0 }));
    if (count > 0) {
      await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key })).catch(() => undefined);
    }
    return { error: "Storage limit reached." };
  }

  // Increment the group's photo count — fire-and-forget, best-effort
  if (photo.groupId) {
    db.photoGroup.update({
      where: { id: photo.groupId },
      data: { photoCount: { increment: 1 } },
    }).catch((err: Error) =>
      console.error("[completeMultipartUpload] Group photoCount increment failed:", err.message)
    );
  }

  // Thumbnail generation is intentionally fire-and-forget:
  // the photo is already usable; the thumb + EXIF appear once processing finishes.
  createThumbnail(key)
    .then(({ thumbKey, width: tw, height: th, exifBuffer }) => {
      const exif = exifBuffer ? parseExifBuffer(exifBuffer) : null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (db.photo.update as any)({
        where: { id: photoId },
        data: {
          thumbS3Key: thumbKey,
          // Overwrite with orientation-corrected dimensions from sharp
          ...(tw != null ? { width: tw } : {}),
          ...(th != null ? { height: th } : {}),
          exifCameraMake:   exif?.exifCameraMake   ?? null,
          exifCameraModel:  exif?.exifCameraModel  ?? null,
          exifFocalLength:  exif?.exifFocalLength  ?? null,
          exifAperture:     exif?.exifAperture     ?? null,
          exifShutterSpeed: exif?.exifShutterSpeed ?? null,
          exifIso:          exif?.exifIso          ?? null,
          exifShootDate:    exif?.exifShootDate    ?? null,
        },
      });
    })
    .catch((err: Error) =>
      console.error("[completeMultipartUpload] Thumbnail failed:", err.message)
    );

  // Face indexing — fire-and-forget so the upload response is never delayed.
  // Only runs when the photographer has enabled face indexing for this event.
  if (photo.event.faceIndexingEnabled) {
    db.faceIndexingJob.create({
      data: { eventId: photo.eventId, status: "PENDING", totalPhotos: 1 },
      select: { id: true },
    })
      .then((job) => {
        processSinglePhotoFaces(
          { id: photo.id, s3Key: photo.s3Key, eventId: photo.eventId },
          job.id
        ).catch((err: Error) =>
          console.error("[completeMultipartUpload] Face indexing failed:", err.message)
        );
      })
      .catch((err: Error) =>
        console.error("[completeMultipartUpload] FaceIndexingJob create failed:", err.message)
      );
  }

  return { success: true, photoId };
}

// ─── 4. abortMultipartUpload ──────────────────────────────────────────────────

export async function abortMultipartUpload(
  s3Key: string,
  uploadId: string,
  photoId: string
): Promise<{ success: true } | { error: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  // Verify ownership before touching anything; only unfinished uploads can be aborted (a finished photo
  // is removed through the normal delete, which also frees its storage and files)
  const photo = await db.photo.findFirst({
    where: { id: photoId, event: eventAccess(session.user.id), status: "UPLOADING" },
    select: { id: true, s3Key: true },
  });
  if (!photo) return { error: "Photo not found." };
  void s3Key; // the browser's key is not trusted

  // Tell S3 to discard all uploaded parts — this releases S3 storage. NoSuchUpload: the parts were
  // already assembled (a completion failed after that step), so the assembled object goes instead.
  try {
    await s3.send(
      new AbortMultipartUploadCommand({
        Bucket: BUCKET,
        Key: photo.s3Key,
        UploadId: uploadId,
      })
    );
  } catch (err) {
    if ((err as { name?: string }).name !== "NoSuchUpload") throw err;
  }

  // Remove the in-progress Photo row — storage was never incremented so no decrement needed
  const { count } = await db.photo.deleteMany({ where: { id: photoId, status: "UPLOADING" } });
  if (count > 0) await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: photo.s3Key })).catch(() => undefined);

  return { success: true };
}
