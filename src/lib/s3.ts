"use server";

import { eventAccess, studioSeat } from "@/lib/studio-access";
import { db } from "@/lib/db";
import { getServerT } from "@/lib/i18n/server";
import {
  PutObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getServerSession } from "next-auth";
import { authOptions } from "./auth";
import { checkStorageLimit } from "./storage";
import { createS3Client } from "@/lib/storage-client";

const s3 = createS3Client();

// Caps for the small uploads that are not counted against the storage limit
const MAX_COVER_BYTES = 25 * 1024 * 1024;
const MAX_QR_BG_BYTES = 10 * 1024 * 1024;
const MAX_LOGO_BYTES = 5 * 1024 * 1024;

export type PresignedUrlResult =
  | { url: string; key: string }
  | { error: "STORAGE_LIMIT_REACHED"; used: bigint; limit: bigint }
  | { error: string };

/**
 * Returns a presigned PUT URL for direct browser-to-S3 upload.
 * The caller is responsible for saving the returned key to the Photo table
 * after the upload succeeds.
 */
export async function getPresignedUploadUrl(
  eventId: string,
  filename: string,
  contentType: string,
  fileSizeBytes: number
): Promise<PresignedUrlResult> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };
  const seat = await studioSeat(session.user.id);
  if (!seat) return { error: "Unauthorized." };

  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!event) return { error: "Event not found." };

  const bucket = process.env.S3_BUCKET;
  if (!bucket) return { error: "S3 bucket is not configured." };

  const { allowed, overdue, used, limit } = await checkStorageLimit(seat.ownerId, fileSizeBytes);
  if (overdue) return { error: (await getServerT()).billing.paymentOverdue };
  if (!allowed) return { error: "STORAGE_LIMIT_REACHED", used, limit };

  // Sanitise filename: strip path separators, collapse spaces
  const safeName = filename
    .replace(/[/\\]/g, "")
    .replace(/\s+/g, "_")
    .toLowerCase();

  const key = `photographers/${seat.ownerId}/events/${eventId}/${Date.now()}-${safeName}`;

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
  });

  const url = await getSignedUrl(s3, command, { expiresIn: 600 }); // 10 min

  return { url, key };
}

/**
 * Returns a presigned PUT URL for a cover photo.
 * Key lives under a dedicated `cover/` prefix so it's easy to identify.
 */
export async function getPresignedCoverUploadUrl(
  eventId: string,
  filename: string,
  contentType: string,
  fileSizeBytes: number
): Promise<PresignedUrlResult> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };
  const seat = await studioSeat(session.user.id);
  if (!seat) return { error: "Unauthorized." };

  const event = await db.event.findFirst({
    where: { id: eventId, ...eventAccess(session.user.id) },
    select: { id: true },
  });
  if (!event) return { error: "Event not found." };

  const bucket = process.env.S3_BUCKET;
  if (!bucket) return { error: "S3 bucket is not configured." };

  if (!Number.isSafeInteger(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > MAX_COVER_BYTES) {
    return { error: "Cover photos can be at most 25 MB." };
  }
  const { allowed, overdue, used, limit } = await checkStorageLimit(seat.ownerId, fileSizeBytes);
  if (overdue) return { error: (await getServerT()).billing.paymentOverdue };
  if (!allowed) return { error: "STORAGE_LIMIT_REACHED", used, limit };

  const safeName = filename
    .replace(/[/\\]/g, "")
    .replace(/\s+/g, "_")
    .toLowerCase();

  const key = `photographers/${seat.ownerId}/events/${eventId}/cover/${Date.now()}-${safeName}`;

  // The size is signed into the link: storage refuses an upload of any other size.
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
    ContentLength: fileSizeBytes,
  });

  const url = await getSignedUrl(s3, command, { expiresIn: 300 }); // 5 min
  return { url, key };
}

/**
 * Returns a presigned GET URL that forces a browser download.
 * Valid for 5 minutes — short enough to limit sharing of the URL itself.
 */
export async function getPresignedDownloadUrl(
  key: string,
  filename: string
): Promise<string> {
  const bucket = process.env.S3_BUCKET!;
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
    // Forces "Save As" dialog instead of in-browser display
    ResponseContentDisposition: `attachment; filename="${encodeURIComponent(filename)}"`,
  });
  return getSignedUrl(s3, command, { expiresIn: 300 }); // 5 min
}

/**
 * Returns a presigned PUT URL for a studio logo.
 * Key lives under branding/{userId}/logo/
 */
export async function getPresignedLogoUploadUrl(
  filename: string,
  contentType: string,
  fileSizeBytes: number
): Promise<PresignedUrlResult> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };
  const seat = await studioSeat(session.user.id);
  if (seat?.role !== "OWNER") return { error: "Only the studio owner can change branding." };

  const bucket = process.env.S3_BUCKET;
  if (!bucket) return { error: "S3 bucket is not configured." };

  const safeName = filename
    .replace(/[/\\]/g, "")
    .replace(/\s+/g, "_")
    .toLowerCase();

  const key = `branding/${seat.ownerId}/logo/${Date.now()}-${safeName}`;

  if (!Number.isSafeInteger(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > MAX_LOGO_BYTES) {
    return { error: "Logos can be at most 5 MB." };
  }
  // The size is signed into the link: storage refuses an upload of any other size.
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
    ContentLength: fileSizeBytes,
  });

  const url = await getSignedUrl(s3, command, { expiresIn: 300 });
  return { url, key };
}

export async function getPresignedQrBgUploadUrl(
  sharedLinkId: string,
  filename: string,
  contentType: string,
  fileSizeBytes: number
): Promise<PresignedUrlResult> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };
  const link = await db.sharedLink.findFirst({
    where: { id: sharedLinkId, event: eventAccess(session.user.id) },
    select: { eventId: true, event: { select: { userId: true } } },
  });
  if (!link) return { error: "Link not found." };
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) {
    return { error: "Use a JPEG, PNG or WebP image." };
  }
  if (!Number.isSafeInteger(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > MAX_QR_BG_BYTES) {
    return { error: "Backgrounds can be at most 10 MB." };
  }

  const bucket = process.env.S3_BUCKET;
  if (!bucket) return { error: "S3 bucket is not configured." };
  const safeName = filename.replace(/[^a-zA-Z0-9_-]/g, "_").slice(-160);
  const key = `photographers/${link.event.userId}/events/${link.eventId}/qr-bg/${Date.now()}-${safeName}`;

  // The size is signed into the link: storage refuses an upload of any other size.
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
    ContentLength: fileSizeBytes,
  });

  const url = await getSignedUrl(s3, command, { expiresIn: 300 });
  return { url, key };
}

export async function deleteS3Object(key: string): Promise<{ error?: string }> {
  const bucket = process.env.S3_BUCKET;
  if (!bucket) return { error: "S3 bucket is not configured." };

  try {
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    return {};
  } catch (err) {
    return { error: (err as Error).message };
  }
}

/**
 * Delete up to N S3 objects in batches of 1000 (S3 API limit per request).
 * Best-effort — logs errors but never throws.
 */
export async function deleteS3Objects(keys: string[]): Promise<{ deleted: number; errors: number }> {
  const bucket = process.env.S3_BUCKET;
  if (!bucket || keys.length === 0) return { deleted: 0, errors: 0 };

  const BATCH = 1000;
  let deleted = 0;
  let errors = 0;

  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = keys.slice(i, i + BATCH);
    try {
      const res = await s3.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: false },
        })
      );
      deleted += res.Deleted?.length ?? 0;
      errors  += res.Errors?.length  ?? 0;
      if (res.Errors?.length) {
        console.error("[deleteS3Objects] errors:", res.Errors.map((e) => `${e.Key}: ${e.Message}`));
      }
    } catch (err) {
      console.error("[deleteS3Objects] batch failed:", err);
      errors += batch.length;
    }
  }

  return { deleted, errors };
}
