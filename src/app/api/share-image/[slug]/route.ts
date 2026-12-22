import { GetObjectCommand } from "@aws-sdk/client-s3";
import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { SITE_URL } from "@/lib/seo";
import { getSharePreview } from "@/lib/share-preview";
import { createS3Client } from "@/lib/storage-client";

const s3 = createS3Client();

/**
 * GET /api/share-image/[slug]
 *
 * The picture chat apps show for a gallery link: a small copy of the cover photo, only for open links
 * (getSharePreview decides). Everything else gets the PhotoHouse image.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const coverKey = (await getSharePreview(slug))?.coverKey;

  if (coverKey) {
    try {
      const { Body } = await s3.send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: coverKey }));
      const image = await sharp(await Body!.transformToByteArray())
        .rotate()
        .resize(1200, 630, { fit: "cover" })
        .jpeg({ quality: 75 })
        .toBuffer();
      return new NextResponse(new Uint8Array(image), {
        // Short: a link can be locked, or its cover changed, at any time.
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=300" },
      });
    } catch (error) {
      console.error(`[share-image] cover of ${slug} failed:`, error);
    }
  }
  return NextResponse.redirect(new URL("/landing/share.jpg", SITE_URL));
}
