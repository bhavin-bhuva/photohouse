import sharp from "sharp";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createS3Client } from "@/lib/storage-client";
import { thumbKeyFor, previewKeyFor } from "@/lib/storage-keys";

// Standalone S3 client — not imported from s3.ts which is "use server"
const s3 = createS3Client();

export { thumbKeyFor } from "@/lib/storage-keys";

export interface ThumbnailResult {
  thumbKey: string;
  width: number | null;
  height: number | null;
  exifBuffer: Buffer | null;
}

/**
 * Fetches the original from S3, writes an 800 px thumbnail (JPEG q80) and a
 * 1920 px preview (JPEG q85, used for the lightbox when there is no CloudFront
 * image transform), and returns the thumb key plus image metadata.
 *
 * Throws on any error — callers should handle failures as best-effort.
 */
export async function createThumbnail(s3Key: string): Promise<ThumbnailResult> {
  const bucket = process.env.AWS_S3_BUCKET_NAME!;

  const { Body } = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: s3Key }));

  const chunks: Buffer[] = [];
  for await (const chunk of Body as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(chunk));
  }
  const original = Buffer.concat(chunks);

  // Extract metadata before rotation (exif buffer is stripped by .rotate())
  const meta = await sharp(original).metadata();
  let width: number | null = meta.width ?? null;
  let height: number | null = meta.height ?? null;
  // Orientations 5–8 involve 90°/270° rotation — swap reported dimensions
  if (meta.orientation && meta.orientation >= 5 && meta.orientation <= 8) {
    [width, height] = [height, width];
  }
  const exifBuffer = (meta.exif as Buffer | undefined) ?? null;

  const thumbnail = await sharp(original)
    .rotate()                                        // apply EXIF orientation, then strip the tag
    .resize({ width: 800, withoutEnlargement: true })
    .jpeg({ quality: 80, progressive: true })
    .toBuffer();

  const preview = await sharp(original)
    .rotate()
    .resize({ width: 1920, withoutEnlargement: true })
    .jpeg({ quality: 85, progressive: true })
    .toBuffer();

  const thumbKey = thumbKeyFor(s3Key);

  await Promise.all([
    s3.send(new PutObjectCommand({ Bucket: bucket, Key: thumbKey, Body: thumbnail, ContentType: "image/jpeg" })),
    s3.send(new PutObjectCommand({ Bucket: bucket, Key: previewKeyFor(s3Key), Body: preview, ContentType: "image/jpeg" })),
  ]);

  return { thumbKey, width, height, exifBuffer };
}
