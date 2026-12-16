// Server-only helpers (not a "use server" module: nothing here is callable from the browser).
import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { createS3Client } from "@/lib/storage-client";

const s3 = createS3Client();

/** Every key under a prefix (paginated). */
async function listKeys(prefix: string): Promise<string[]> {
  const bucket = process.env.S3_BUCKET;
  if (!bucket) return [];
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
    for (const o of page.Contents ?? []) if (o.Key) keys.push(o.Key);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

/**
 * Face crop images of photos, found by their storage path (`faces/{eventId}/{photoId}_{n}.jpg`, written by
 * the face service) and not only through FaceRecord rows: a crop written while indexing still runs has no
 * row yet, and the rows cascade away with the photo. Best-effort: a listing error returns what was found.
 */
export async function faceCropKeys(eventId: string, photoIds?: string[]): Promise<string[]> {
  // One listing of the event's folder, filtered by photo (one call per photo would be slow and billed)
  const all = await listKeys(`faces/${eventId}/`).catch(() => [] as string[]);
  if (!photoIds) return all;
  const prefixes = new Set(photoIds.map((id) => `faces/${eventId}/${id}_`));
  return all.filter((k) => {
    const cut = k.lastIndexOf("_");
    return cut > 0 && prefixes.has(k.slice(0, cut + 1));
  });
}

/**
 * After faces were removed from clusters (their photos deleted): give each cluster a cover from a face
 * it still has and correct its counts, or delete it when no face is left.
 */
export async function refreshFaceClusters(clusterIds: string[]): Promise<void> {
  for (const id of new Set(clusterIds)) {
    const faces = await db.faceRecord.findMany({
      where: { faceClusterId: id },
      select: { photoId: true, cropS3Key: true, confidence: true },
      orderBy: { confidence: "desc" },
    });
    if (faces.length === 0) {
      await db.faceCluster.deleteMany({ where: { id } });
      continue;
    }
    // updateMany: a clustering run may have replaced the cluster meanwhile (then nothing to do)
    await db.faceCluster.updateMany({
      where: { id },
      data: {
        coverCropS3Key: faces[0].cropS3Key,
        faceCount: faces.length,
        photoCount: new Set(faces.map((f) => f.photoId)).size,
      },
    });
  }
}

/**
 * Deletes photo rows and subtracts their storage in one transaction holding the user's row lock, the
 * same lock completeMultipartUpload takes: a photo finishing its upload during the delete is either
 * still unfinished here (nothing to subtract) or READY and counted (subtracted), never in between.
 * Only READY photos were ever added to the counter. Returns the face clusters that lost faces.
 */
export async function deletePhotoRowsCounted(
  userId: string,
  where: Prisma.PhotoWhereInput
): Promise<{ count: number; clusterIds: string[] }> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const rows = await tx.photo.findMany({ where, select: { id: true, size: true, status: true } });
    if (rows.length === 0) return { count: 0, clusterIds: [] };
    const ids = rows.map((r) => r.id);
    const faces = await tx.faceRecord.findMany({
      where: { photoId: { in: ids }, faceClusterId: { not: null } },
      select: { faceClusterId: true },
      distinct: ["faceClusterId"],
    });
    const { count } = await tx.photo.deleteMany({ where: { id: { in: ids } } }); // face rows cascade
    const bytes = rows.reduce((s, r) => s + (r.status === "READY" ? r.size : 0), 0);
    if (bytes > 0) {
      await tx.user.update({ where: { id: userId }, data: { storageUsedBytes: { decrement: BigInt(bytes) } } });
    }
    return { count, clusterIds: faces.map((f) => f.faceClusterId!) };
  }, { maxWait: 15_000, timeout: 30_000 });
}
