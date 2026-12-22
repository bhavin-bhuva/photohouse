import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

/** Check current membership inside the event query, including nested event filters. */
export function eventAccess(userId: string) {
  return { studio: { members: { some: { userId } } } } satisfies Prisma.EventWhereInput;
}

export async function studioIdFor(userId: string): Promise<string | null> {
  const member = await db.studioMember.findUnique({
    where: { userId },
    select: { studioId: true },
  });
  return member?.studioId ?? null;
}
