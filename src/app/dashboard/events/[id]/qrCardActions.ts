"use server";

import { eventAccess } from "@/lib/studio-access";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { PutObjectCommand } from "@aws-sdk/client-s3";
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
      slug: true,
      accessType: true,
      pinPlain: true,
      event: {
        select: {
          name: true,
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

function buildCardParams(
  link: NonNullable<Awaited<ReturnType<typeof fetchLinkCardData>>>,
  opts: { showPin: boolean; customMessage?: string },
  baseUrl: string
) {
  const studio = link.event.user.studioProfile;
  return {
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
  opts: { showPin: boolean; customMessage?: string },
  baseUrl: string
): Promise<{ data: string } | { error: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const link = await fetchLinkCardData(sharedLinkId, session.user.id);
  if (!link) return { error: "Link not found." };

  try {
    const params = buildCardParams(link, opts, baseUrl);
    const buf = await generateQRCard(params);
    await uploadToS3(`qr-cards/${sharedLinkId}.png`, buf);
    return { data: buf.toString("base64") };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function generateA4SheetForDownload(
  sharedLinkId: string,
  opts: { showPin: boolean; customMessage?: string },
  baseUrl: string
): Promise<{ data: string } | { error: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const link = await fetchLinkCardData(sharedLinkId, session.user.id);
  if (!link) return { error: "Link not found." };

  try {
    const params = buildCardParams(link, opts, baseUrl);
    const buf = await generateA4Sheet([params, params, params, params, params, params]);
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
