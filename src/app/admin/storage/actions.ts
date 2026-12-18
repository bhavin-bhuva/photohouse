"use server";

import { headers } from "next/headers";
import { db } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/admin";
import { clientIp } from "@/lib/client-ip";

async function getIp(): Promise<string | null> {
  const h = await headers();
  return clientIp(h);
}

// ─── Recalculate storage for a single user ────────────────────────────────────

export async function recalculateStorageAction(
  targetUserId: string
): Promise<{ newBytes: string; error?: string }> {
  try {
    await requireSuperAdmin();

    const agg = await db.photo.aggregate({
      where: { event: { userId: targetUserId } },
      _sum:  { size: true },
    });

    const newBytes = BigInt(agg._sum.size ?? 0);

    await db.user.update({
      where: { id: targetUserId },
      data:  { storageUsedBytes: newBytes },
    });

    return { newBytes: newBytes.toString() };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "UNAUTHORIZED" || msg === "FORBIDDEN") return { newBytes: "0", error: "Access denied." };
    return { newBytes: "0", error: "Recalculation failed. Please try again." };
  }
}

// ─── Recalculate storage for ALL users ────────────────────────────────────────

export async function recalculateAllStorageAction(): Promise<{
  updated: number;
  error?: string;
}> {
  try {
    await requireSuperAdmin();

    // Fetch all photographers with their actual photo size sums
    const users = await db.user.findMany({
      where:  { role: "PHOTOGRAPHER" },
      select: { id: true },
    });

    const updates = await Promise.all(
      users.map(async (u) => {
        const agg = await db.photo.aggregate({
          // Only finished photos are counted (uploads add on completion, deletes subtract READY only)
          where: { event: { userId: u.id }, status: "READY" },
          _sum:  { size: true },
        });
        return db.user.update({
          where: { id: u.id },
          data:  { storageUsedBytes: BigInt(agg._sum.size ?? 0) },
        });
      })
    );

    return { updated: updates.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "UNAUTHORIZED" || msg === "FORBIDDEN") return { updated: 0, error: "Access denied." };
    return { updated: 0, error: "Bulk recalculation failed. Please try again." };
  }
}

// ─── Set limits for a user ────────────────────────────────────────

export async function setUserLimitsAction(
  targetUserId: string,
  { storageBytes, maxEvents }: { storageBytes: string | null; maxEvents: number | null },
  reason: string
): Promise<{ error?: string }> {
  try {
    const session = await requireSuperAdmin();
    const ip      = await getIp();

    if (storageBytes !== null && (typeof storageBytes !== "string" || !/^\d+$/.test(storageBytes) || BigInt(storageBytes) <= BigInt(0))) {
      return { error: "Storage must be positive." };
    }
    if (maxEvents !== null && (!Number.isInteger(maxEvents) || maxEvents < 0 || maxEvents > 1_000_000)) {
      return { error: "Events must be a whole number from 0 to 1,000,000." };
    }

    await db.$transaction([
      db.user.update({
        where: { id: targetUserId },
        data:  { storageLimitOverride: storageBytes === null ? null : BigInt(storageBytes), maxEventsOverride: maxEvents },
      }),
      db.adminActivityLog.create({
        data: {
          adminId:    session.user.id,
          action:     "SET_USER_LIMITS",
          targetType: "USER",
          targetId:   targetUserId,
          metadata:   {
            storageBytes,
            maxEvents,
            reason:        reason.trim() || null,
            source:        "manual_override",
          },
          ipAddress: ip,
        },
      }),
    ]);

    return {};
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "UNAUTHORIZED" || msg === "FORBIDDEN") return { error: "Access denied." };
    return { error: "Failed to update limit. Please try again." };
  }
}
