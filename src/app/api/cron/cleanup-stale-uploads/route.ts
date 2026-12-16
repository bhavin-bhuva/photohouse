import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { AbortMultipartUploadCommand, DeleteObjectsCommand, ListMultipartUploadsCommand } from "@aws-sdk/client-s3";
import { createS3Client } from "@/lib/storage-client";
import { STALE_UPLOAD_MS } from "@/lib/storage";

const s3 = createS3Client();
const BUCKET = process.env.S3_BUCKET!;

/**
 * Removes uploads that were started but never finished.
 *
 * A multipart upload creates its Photo row up front (status UPLOADING) so it can
 * resume. If the browser never completes it, the row is hidden everywhere (only
 * READY photos are listed) and stops counting toward the storage limit after
 * STALE_UPLOAD_MS, but it and the incomplete multipart upload stay behind.
 * This deletes those rows and aborts multipart uploads older than the same age.
 *
 * Call with header `x-cron-secret: $CRON_SECRET` (e.g. hourly).
 */
export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-cron-secret");
  if (!secret || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cutoff = new Date(Date.now() - STALE_UPLOAD_MS);

  // ── Stale rows ───────────────────────────────────────────────────────────────
  // Nothing was ever counted for them (storageUsedBytes and group counts are only
  // incremented on completion), so deleting the row is enough.
  // Their objects are deleted too: an upload can be assembled and still be left UPLOADING (a crash
  // between the two steps), and then it would sit in the bucket uncounted forever.
  const stale = await db.photo.findMany({
    where: { status: "UPLOADING", createdAt: { lt: cutoff } },
    select: { id: true, s3Key: true },
    take: 1000,
  });
  // Rows first, then objects only for rows really removed: one finishing right now keeps its file.
  const { count: rowsDeleted } = await db.photo.deleteMany({
    where: { id: { in: stale.map((p) => p.id) }, status: "UPLOADING" },
  });
  const kept = new Set(
    (await db.photo.findMany({ where: { id: { in: stale.map((p) => p.id) } }, select: { id: true } })).map((p) => p.id)
  );
  const orphanKeys = stale.filter((p) => !kept.has(p.id)).map((p) => p.s3Key);
  if (orphanKeys.length > 0) {
    try {
      const res = await s3.send(new DeleteObjectsCommand({
        Bucket: BUCKET,
        Delete: { Objects: orphanKeys.map((Key) => ({ Key })), Quiet: true },
      }));
      if (res.Errors?.length) {
        console.error("[cleanup-stale-uploads] objects left (delete by hand):", res.Errors.map((e) => e.Key).join(", "));
      }
    } catch (err) {
      console.error("[cleanup-stale-uploads] objects left (delete by hand):", orphanKeys.join(", "), (err as Error).message);
    }
  }

  // ── Incomplete multipart uploads in the bucket ──────────────────────────────
  let aborted = 0;
  let abortErrors = 0;
  let keyMarker: string | undefined;
  let uploadIdMarker: string | undefined;
  do {
    const page = await s3.send(
      new ListMultipartUploadsCommand({
        Bucket: BUCKET,
        Prefix: "photographers/",
        KeyMarker: keyMarker,
        UploadIdMarker: uploadIdMarker,
      })
    );
    for (const u of page.Uploads ?? []) {
      if (!u.Key || !u.UploadId || !u.Initiated || u.Initiated >= cutoff) continue;
      try {
        await s3.send(new AbortMultipartUploadCommand({ Bucket: BUCKET, Key: u.Key, UploadId: u.UploadId }));
        aborted++;
      } catch (err) {
        abortErrors++;
        console.error("[cleanup-stale-uploads] abort failed:", u.Key, (err as Error).message);
      }
    }
    keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
    uploadIdMarker = page.IsTruncated ? page.NextUploadIdMarker : undefined;
  } while (keyMarker);

  return NextResponse.json({ rowsDeleted, aborted, abortErrors });
}
