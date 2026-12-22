"use server";

import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getServerT } from "@/lib/i18n/server";

export async function joinStudioAction(token: string, formData: FormData) {
  const t = await getServerT();
  const name = formData.get("name");
  const password = formData.get("password");
  if (typeof name !== "string" || !name.trim() || typeof password !== "string" || password.length < 8) {
    return { error: t.join.required };
  }
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const where = { tokenHash, expiresAt: { gt: new Date() } };
  if (!(await db.studioInvite.findUnique({ where, select: { id: true } }))) return { error: t.join.invalid };

  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const joined = await db.$transaction(async (tx) => {
      const invite = await tx.studioInvite.findUnique({
        where: { tokenHash, expiresAt: { gt: new Date() } },
      });
      if (!invite) return false;
      // An upsert may have replaced the token while keeping the same invite id.
      const claimed = await tx.studioInvite.deleteMany({
        where: { id: invite.id, tokenHash, expiresAt: { gt: new Date() } },
      });
      if (claimed.count !== 1) return false;
      await tx.user.create({
        data: {
          name: name.trim(),
          email: invite.email,
          passwordHash,
          studioMember: { create: { studioId: invite.studioId, role: "MEMBER" } },
        },
      });
      return true;
    });
    if (!joined) return { error: t.join.invalid };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: t.team.exists };
    }
    throw error;
  }
  redirect("/login?registered=true");
}
