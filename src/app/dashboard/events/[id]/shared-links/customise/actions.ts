"use server";

import { eventAccess } from "@/lib/studio-access";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  GALLERY_THEMES,
  INTRO_ANIMATIONS,
} from "@/lib/plans";
import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function requireOwnership(sharedLinkId: string, userId: string) {
  const link = await db.sharedLink.findFirst({
    where: { id: sharedLinkId, event: eventAccess(userId) },
    select: { id: true, event: { select: { userId: true } } },
  });
  if (!link) throw new Error("Link not found or access denied.");
  return link;
}


// ─── updateGalleryCustomisation ───────────────────────────────────────────────

export interface UpdateGalleryData {
  theme?: string;
  welcomeEnabled?: boolean;
  welcomeMessage?: string;
  welcomeHeroPhotoId?: string | null;
  introAnimation?: string;
  showPhotoCount?: boolean;
  showEventDate?: boolean;
  galleryTitle?: string;
  gallerySubtitle?: string;
}

export async function updateGalleryCustomisation(
  sharedLinkId: string,
  data: UpdateGalleryData
): Promise<{ error?: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  try {
    await requireOwnership(sharedLinkId, session.user.id);
  } catch (e) {
    return { error: (e as Error).message };
  }


  if (data.theme !== undefined && !GALLERY_THEMES.includes(data.theme)) {
    return {
      error: `Theme "${data.theme}" is invalid.`,
    };
  }

  if (
    data.introAnimation !== undefined &&
    !INTRO_ANIMATIONS.includes(data.introAnimation)
  ) {
    return {
      error: `Animation "${data.introAnimation}" is invalid.`,
    };
  }

  // Validate welcomeHeroPhotoId belongs to the same event (prevent cross-event access)
  if (data.welcomeHeroPhotoId) {
    const photo = await db.photo.findFirst({
      where: {
        id: data.welcomeHeroPhotoId,
        event: eventAccess(session.user.id),
      },
      select: { id: true },
    });
    if (!photo) return { error: "Hero photo not found or access denied." };
  }

  await db.sharedLink.update({
    where: { id: sharedLinkId },
    data: {
      ...(data.theme !== undefined && { theme: data.theme }),
      ...(data.welcomeEnabled !== undefined && { welcomeEnabled: data.welcomeEnabled }),
      ...(data.welcomeMessage !== undefined && { welcomeMessage: data.welcomeMessage }),
      ...(data.welcomeHeroPhotoId !== undefined && { welcomeHeroPhotoId: data.welcomeHeroPhotoId }),
      ...(data.introAnimation !== undefined && { introAnimation: data.introAnimation }),
      ...(data.showPhotoCount !== undefined && { showPhotoCount: data.showPhotoCount }),
      ...(data.showEventDate !== undefined && { showEventDate: data.showEventDate }),
      ...(data.galleryTitle !== undefined && { galleryTitle: data.galleryTitle }),
      ...(data.gallerySubtitle !== undefined && { gallerySubtitle: data.gallerySubtitle }),
      // Invalidate cached QR card — will regenerate with new settings on next download
      qrCardS3Key: null,
    },
  });

  revalidatePath(`/dashboard/events`);
  return {};
}

// ─── previewGalleryExperience ─────────────────────────────────────────────────

export async function previewGalleryExperience(
  sharedLinkId: string
): Promise<{ previewUrl: string } | { error: string }> {
  const session = await getServerSession(authOptions);
  if (!session) return { error: "Unauthorized." };

  const link = await db.sharedLink.findFirst({
    where: { id: sharedLinkId, event: eventAccess(session.user.id) },
    select: { slug: true },
  });
  if (!link) return { error: "Link not found or access denied." };

  // Purge expired tokens for this link (best-effort cleanup)
  await db.previewToken.deleteMany({
    where: { sharedLinkId, expiresAt: { lt: new Date() } },
  }).catch(() => null);

  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

  await db.previewToken.create({
    data: { token, sharedLinkId, expiresAt },
  });

  const previewUrl = `/share/${link.slug}/preview?token=${token}`;
  return { previewUrl };
}
