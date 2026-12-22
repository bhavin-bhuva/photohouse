import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

/** Check current membership inside the event query, including nested event filters. */
export function eventAccess(userId: string) {
  return { studio: { members: { some: { userId } } } } satisfies Prisma.EventWhereInput;
}

/** Resolve current membership and payer together. Ownerless studios have no usable seat. */
export async function studioSeat(userId: string) {
  const member = await db.studioMember.findUnique({
    where: { userId },
    select: {
      studioId: true,
      role: true,
      studio: { select: {
        members: { where: { role: "OWNER" }, select: { userId: true }, take: 1 },
      } },
    },
  });
  const ownerId = member?.studio.members[0]?.userId;
  return member && ownerId ? { studioId: member.studioId, role: member.role, ownerId } : null;
}
