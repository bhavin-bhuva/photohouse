"use server";

import { eventAccess } from "@/lib/studio-access";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseQrCardStyle, type QrCardStyle } from "@/lib/qr-card-style";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { generateQRCode } from "@/lib/qrGenerator";
import { generateQRCard, generateA4Sheet } from "@/lib/qrCardGenerator";
import { createS3Client } from "@/lib/storage-client";

// Lazy-initialized to avoid module-level AWS SDK side effects during SSR prerender
function getS3() {
  return createS3Client();
}

async function fetchLinkCardData(sharedLinkId: string, userId: string) {
  return db.sharedLink.findFirst({
    where: { id: sharedLinkId, event: eventAccess(userId) },
    select: {
      qrCardBgS3Key: true,
      slug: true,
      accessType: true,
      pinPlain: true,
      event: {
        select: {
          id: true, userId: true, name: true,
          user: {
            select: {
              studioProfile: {
                select: { studioName: true, logoS3Key: true, brandColor: true },
              },
            },
          },
        },
      },
    },
  });
}

async function buildCardParams(
  link: NonNullable<Awaited<ReturnType<typeof fetchLinkCardData>>>,
  opts: QrCardStyle & { showPin: boolean; customMessage?: string },
  baseUrl: string
) {
  const { orientation, bgColor, bgBlur, bgOpacity, bgS3Key } = parseQrCardStyle({
    ...opts,
    bgS3Key: opts.bgS3Key === undefined ? link.qrCardBgS3Key : opts.bgS3Key,
  }, { ownerId: link.event.userId, eventId: link.event.id });
  let bgImage: Buffer | undefined;
  if (bgS3Key) {
    try {
      const { Body } = await getS3().send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: bgS3Key }));
      if (Body) bgImage = Buffer.from(await Body.transformToByteArray());
    } catch {
      // A missing background should not prevent a download.
    }
  }
  const studio = link.event.user.studioProfile;
  return {
    orientation, bgColor: bgColor ?? undefined, bgBlur, bgOpacity, bgImage,
    galleryUrl: `${baseUrl}/share/${link.slug}`,
    eventTitle: link.event.name,
    studioName: studio?.studioName ?? "PhotoHouse",
    studioLogoS3Key: studio?.logoS3Key ?? undefined,
    brandColor: studio?.brandColor ?? "#1a1a1a",
    showPin: opts.showPin && link.accessType === "PIN",
    pin: link.pinPlain ?? undefined,
    customMessage: opts.customMessage?.trim() || undefined,
  };
}

async function uploadToS3(key: string, buf: Buffer) {
  await getS3().send(
    new PutObjectCommand({
      Bucket: process.env.S3_BUCKET!,
      Key: key,
      Body: buf,
      ContentType: "image/png",
    })
  );
}

export async function generateQRCardForDownload(
  sharedLinkId: string,
  opts: QrCardStyle & { showPin: boolean; customMessage?: string },
  baseUrl: string
): Promise<{ data: string } | { error: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const link = await fetchLinkCardData(sharedLinkId, session.user.id);
  if (!link) return { error: "Link not found." };

  try {
    const params = await buildCardParams(link, opts, baseUrl);
    const buf = await generateQRCard(params);
    await uploadToS3(`qr-cards/${sharedLinkId}.png`, buf);
    return { data: buf.toString("base64") };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function generateA4SheetForDownload(
  sharedLinkId: string,
  opts: QrCardStyle & { showPin: boolean; customMessage?: string },
  baseUrl: string
): Promise<{ data: string } | { error: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const link = await fetchLinkCardData(sharedLinkId, session.user.id);
  if (!link) return { error: "Link not found." };

  try {
    const params = await buildCardParams(link, opts, baseUrl);
    const buf = await generateA4Sheet(Array(9).fill(params));
    await uploadToS3(`qr-cards/${sharedLinkId}-a4.png`, buf);
    return { data: buf.toString("base64") };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function generateQROnlyForDownload(
  sharedLinkId: string,
  baseUrl: string
): Promise<{ data: string } | { error: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const link = await db.sharedLink.findFirst({
    where: { id: sharedLinkId, event: eventAccess(session.user.id) },
    select: { slug: true },
  });
  if (!link) return { error: "Link not found." };

  try {
    const buf = await generateQRCode(`${baseUrl}/share/${link.slug}`, {
      size: 600,
      margin: 2,
    });
    return { data: buf.toString("base64") };
  } catch (err) {
    return { error: (err as Error).message };
  }
}
