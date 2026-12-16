import { db } from "@/lib/db";

type Role = "PHOTOGRAPHER" | "SUPER_ADMIN";

/**
 * The account behind a session token, as it is NOW in the database. Sessions are JWTs that live for
 * days, so the role and suspension stored in the token go stale: a suspended (or deleted) user must lose
 * access at once, and a role change must apply at once. Returns null when the session must end.
 */
export async function activeAccount(userId: string | undefined | null): Promise<{ role: Role } | null> {
  if (!userId) return null;
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true, isSuspended: true } });
  if (!user || user.isSuspended) return null;
  return { role: user.role as Role };
}
