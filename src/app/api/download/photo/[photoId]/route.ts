import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import type { Readable } from "stream";
import { db } from "@/lib/db";
import { verifyShareToken } from "@/lib/share-token";
import { applyWatermark } from "@/lib/watermark";
import { createS3Client } from "@/lib/storage-client";
import { hiddenGroupIdsForEvent, isInGroups } from "@/lib/group-visibility";

const s3 = createS3Client();

/** Replaces the file extension with `.jpg` when a watermark re-encodes the image to JPEG. */
function toJpgFilename(filename: string): string {
  const lastDot = filename.lastIndexOf(".");
  const base = lastDot > 0 ? filename.slice(0, lastDot) : filename;
  return `${base}.jpg`;
}

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ photoId: string }> }
) {
  const { photoId } = await params;
  const slug = req.nextUrl.searchParams.get("slug");

  if (!slug) {
    return NextResponse.json({ error: "Missing slug" }, { status: 400 });
  }

  // ── Verify share cookie ────────────────────────────────────────────────────
  const cookieStore = await cookies();
  const token = cookieStore.get(`share_${slug}`)?.value;
  if (!token || !verifyShareToken(slug, token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // ── Load photo + photographer profile ──────────────────────────────────────
  const photo = await db.photo.findFirst({
    where: {
      id: photoId,
      status: "READY",
      event: { sharedLinks: { some: { slug } } },
    },
    select: {
      s3Key: true,
      filename: true,
      groupId: true,
      eventId: true,
      event: {
        select: {
          sharedLinks: {
            where: { slug },
            select: { expiresAt: true, downloadsEnabled: true, groupVisibilityOverrides: true },
          },
          user: {
            select: {
              isSuspended: true,
              subscription: { select: { planTier: true } },
              studioProfile: {
                select: {
                  studioName: true,
                  logoS3Key: true,
                  watermarkEnabled: true,
                  watermarkPosition: true,
                  watermarkOpacity: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!photo) {
    return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  }

  // A suspended photographer's galleries are unavailable, downloads included
  if (photo.event.user.isSuspended) {
    return NextResponse.json({ error: "Gallery unavailable" }, { status: 403 });
  }

  // Check link expiry
  const link = photo.event.sharedLinks[0];
  if (link?.expiresAt && new Date() > link.expiresAt) {
    return NextResponse.json({ error: "Link expired" }, { status: 410 });
  }

  if (!link?.downloadsEnabled) {
    return NextResponse.json({ error: "Downloads are disabled for this gallery" }, { status: 403 });
  }

  // A photo in a group hidden from this link is treated as not found.
  if (isInGroups(photo.groupId, await hiddenGroupIdsForEvent(photo.eventId, link.groupVisibilityOverrides))) {
    return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  }

  // ── Fetch photo from S3 ────────────────────────────────────────────────────
  const { Body, ContentType } = await s3.send(
    new GetObjectCommand({
      Bucket: process.env.S3_BUCKET!,
      Key: photo.s3Key,
    })
  );

  if (!Body) {
    return NextResponse.json({ error: "Photo unavailable" }, { status: 502 });
  }

  let buffer = await streamToBuffer(Body as Readable);
  const original = buffer;

  // ── Apply watermark for PRO / STUDIO plans ─────────────────────────────────
  const plan = photo.event.user.subscription?.planTier ?? "FREE";
  const studioProfile = photo.event.user.studioProfile;

  if (plan !== "FREE" && studioProfile) {
    try {
      buffer = await applyWatermark(buffer, {
        studioName: studioProfile.studioName,
        logoS3Key: studioProfile.logoS3Key,
        watermarkEnabled: studioProfile.watermarkEnabled,
        watermarkPosition: studioProfile.watermarkPosition,
        watermarkOpacity: studioProfile.watermarkOpacity,
      });
    } catch (err) {
      // Watermark failure should not block the download
      console.error("[download-photo] watermark error", err);
    }
  }

  // ── Respond ────────────────────────────────────────────────────────────────
  const watermarked = buffer !== original;
  const contentType = watermarked
    ? "image/jpeg"
    : (ContentType || "application/octet-stream");
  const downloadFilename = watermarked ? toJpgFilename(photo.filename) : photo.filename;
  const asciiFilename = downloadFilename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const utf8Filename = encodeURIComponent(downloadFilename).replace(
    /['()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()
  );

  return new NextResponse(buffer as unknown as BodyInit, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${asciiFilename}"; filename*=UTF-8''${utf8Filename}`,
      "Content-Length": String(buffer.byteLength),
      "Cache-Control": "no-store",
    },
  });
}
