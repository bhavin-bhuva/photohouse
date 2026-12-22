import { db } from "@/lib/db";

/**
 * What anyone holding a gallery link may see before opening it (chat apps fetch this without a password).
 * Null for missing, expired and suspended galleries. `coverKey` is set only on open links: a password or
 * PIN gallery never shows a photo here.
 */
export async function getSharePreview(slug: string) {
  const link = await db.sharedLink.findUnique({
    where: { slug },
    select: {
      accessType: true,
      expiresAt: true,
      event: {
        select: {
          name: true,
          coverPhotoKey: true,
          user: { select: { isSuspended: true, studioProfile: { select: { studioName: true } } } },
        },
      },
    },
  });
  if (!link || link.event.user.isSuspended || (link.expiresAt && new Date() > link.expiresAt)) return null;
  return {
    accessType: link.accessType,
    eventName: link.event.name,
    studioName: link.event.user.studioProfile?.studioName ?? null,
    coverKey: link.accessType === "NONE" ? link.event.coverPhotoKey : null,
  };
}
