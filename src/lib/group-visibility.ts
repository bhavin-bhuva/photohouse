import { db } from "@/lib/db";

/**
 * Photo groups a shared link must not show. A group is hidden when the link's override says so, or,
 * without an override, when the group itself is hidden ("Hide from gallery"). Photos in a hidden group
 * must not be listed, downloaded, selected or returned by face search through that link.
 */
export function hiddenGroupIds(
  groups: { id: string; isVisible: boolean }[],
  overrides: unknown
): string[] {
  const o = overrides && typeof overrides === "object" ? (overrides as Record<string, unknown>) : null;
  return groups.filter((g) => !(o && g.id in o ? Boolean(o[g.id]) : g.isVisible)).map((g) => g.id);
}

export async function hiddenGroupIdsForEvent(eventId: string, overrides: unknown): Promise<string[]> {
  const groups = await db.photoGroup.findMany({ where: { eventId }, select: { id: true, isVisible: true } });
  return hiddenGroupIds(groups, overrides);
}

/** Prisma `where` fragment for photos outside the given groups (ungrouped photos always pass). */
export function outsideGroups(ids: string[]) {
  return ids.length ? { OR: [{ groupId: null }, { groupId: { notIn: ids } }] } : {};
}

export function isInGroups(groupId: string | null, ids: string[]): boolean {
  return groupId !== null && ids.includes(groupId);
}
