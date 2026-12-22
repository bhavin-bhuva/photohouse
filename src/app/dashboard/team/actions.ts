"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { getServerT } from "@/lib/i18n/server";
import { studioSeat } from "@/lib/studio-access";

async function ownerStudio() {
  const session = await getServerSession(authOptions);
  const seat = session && (await studioSeat(session.user.id));
  if (seat?.role !== "OWNER") redirect("/dashboard?error=access_denied");
  return seat.studioId;
}

export async function createInviteAction(input: string) {
  const studioId = await ownerStudio();
  const t = await getServerT();
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+$/.test(email)) return { error: t.team.invalid };
  if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
    return { error: t.team.exists };
  }

  const token = randomBytes(32).toString("base64url");
  const data = {
    tokenHash: createHash("sha256").update(token).digest("hex"),
    expiresAt: new Date(Date.now() + 7 * 86400000),
  };
  await db.studioInvite.deleteMany({ where: { studioId, expiresAt: { lte: new Date() } } });
  await db.studioInvite.upsert({
    where: { studioId_email: { studioId, email } },
    update: data,
    create: { studioId, email, ...data },
  });
  revalidatePath("/dashboard/team");
  return { link: `${process.env.NEXTAUTH_URL}/join/${token}` };
}

export async function cancelInviteAction(inviteId: string) {
  const studioId = await ownerStudio();
  if (typeof inviteId !== "string" || !inviteId) return { error: (await getServerT()).team.missing };
  await db.studioInvite.deleteMany({ where: { id: inviteId, studioId } });
  revalidatePath("/dashboard/team");
}

export async function removeMemberAction(userId: string) {
  const studioId = await ownerStudio();
  if (typeof userId !== "string" || !userId) return { error: (await getServerT()).team.missing };
  const result = await db.user.deleteMany({
    where: { id: userId, role: "PHOTOGRAPHER", studioMember: { studioId, role: "MEMBER" } },
  });
  revalidatePath("/dashboard/team");
  if (!result.count) return { error: (await getServerT()).team.missing };
}
