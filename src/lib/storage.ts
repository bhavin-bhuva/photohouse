import { billingSettings, graceEnd } from "./billing";
import { type PlanTier, PLAN_LABEL, eventLimitLabel } from "./plans";
import { getEventLimits, getPlanStorageLimits } from "./platform-settings";
import { db } from "@/lib/db";

// ─── Culling plan limits ───────────────────────────────────────────────────────

export type CullingFeature = "sharpness" | "blink" | "aesthetic" | "burst";

export interface CullingLimits {
  enabled: boolean;
  maxPhotos: number; // Infinity = unlimited
  features: CullingFeature[];
}

export const PLAN_CULLING_LIMITS: Record<PlanTier, CullingLimits> = {
  FREE:   { enabled: false, maxPhotos: 0,        features: [] },
  PAY_AS_YOU_GO: { enabled: true,  maxPhotos: Infinity,  features: ["sharpness", "blink", "aesthetic", "burst"] },
};

export function getCullingLimits(tier: PlanTier): CullingLimits {
  return PLAN_CULLING_LIMITS[tier];
}

export async function getStorageLimitForTier(tier: PlanTier): Promise<bigint> {
  return (await getPlanStorageLimits())[tier];
}

export async function getPlanOptions() {
  const [events, storage] = await Promise.all([getEventLimits(), getPlanStorageLimits()]);
  return (Object.keys(PLAN_LABEL) as PlanTier[]).map(value => ({
    value,
    label: PLAN_LABEL[value],
    desc: `${eventLimitLabel(events[value])} · ${formatStorageSize(storage[value])}`,
  }));
}

/** Format a byte count as a human-readable size string, e.g. "50 GB". */
export function formatStorageSize(bytes: bigint): string {
  const gb = Number(bytes) / 1_073_741_824;
  if (gb >= 1) return `${parseFloat(gb.toFixed(gb >= 10 ? 0 : 1))} GB`;
  const mb = Number(bytes) / 1_048_576;
  if (mb >= 1) return `${parseFloat(mb.toFixed(0))} MB`;
  return `${parseFloat((Number(bytes) / 1_024).toFixed(0))} KB`;
}

export async function getStorageUsed(userId: string): Promise<bigint> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { storageUsedBytes: true },
  });
  return user.storageUsedBytes;
}

/** An UPLOADING photo older than this is treated as abandoned. */
export const STALE_UPLOAD_MS = 24 * 60 * 60 * 1000;

export async function checkStorageLimit(
  userId: string,
  incomingFileBytes: number
): Promise<{ allowed: boolean; overdue: boolean; used: bigint; limit: bigint; percentUsed: number; customStorageLimit: boolean }> {
  const [user, sizeAgg] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { storageLimit: true, storageLimitOverride: true, subscription: { select: { planTier: true, paymentFailedAt: true } } },
    }),
    db.photo.aggregate({
      where: {
        event: { userId },
        // Finished photos, plus uploads still in progress (they reserve their size).
        // Uploads abandoned for longer than STALE_UPLOAD_MS stop counting and are
        // removed by /api/cron/cleanup-stale-uploads.
        OR: [
          { status: "READY" },
          { status: "UPLOADING", createdAt: { gte: new Date(Date.now() - STALE_UPLOAD_MS) } },
        ],
      },
      _sum: { size: true },
    }),
  ]);

  const limit = user.storageLimitOverride ?? user.storageLimit;
  const used = BigInt(sizeAgg._sum.size ?? 0);
  const incoming = BigInt(incomingFileBytes);
  const sub = user.subscription;
  const overdue = sub?.planTier === "PAY_AS_YOU_GO" && sub.paymentFailedAt &&
    graceEnd(sub.paymentFailedAt, (await billingSettings()).graceDays) <= new Date();
  const allowed = !overdue && used + incoming <= limit;
  const percentUsed = limit > 0n ? Number((used * 10000n) / limit) / 100 : 100;

  // Changing plan will not help these users. Direct them to support.
  return { allowed, overdue: Boolean(overdue), used, limit, percentUsed, customStorageLimit: user.storageLimitOverride !== null || user.subscription?.planTier === "PAY_AS_YOU_GO" };
}

export async function incrementStorage(userId: string, bytes: number): Promise<void> {
  await db.user.update({
    where: { id: userId },
    data: { storageUsedBytes: { increment: BigInt(bytes) } },
  });
}

export async function decrementStorage(userId: string, bytes: number): Promise<void> {
  await db.user.update({
    where: { id: userId },
    data: { storageUsedBytes: { decrement: BigInt(bytes) } },
  });
}

export function formatBytes(used: bigint, limit: bigint): string {
  const fmt = (b: bigint): string => {
    const gb = Number(b) / 1_073_741_824;
    if (gb >= 1) return `${parseFloat(gb.toFixed(1))} GB`;
    const mb = Number(b) / 1_048_576;
    if (mb >= 1) return `${parseFloat(mb.toFixed(1))} MB`;
    const kb = Number(b) / 1_024;
    return `${parseFloat(kb.toFixed(1))} KB`;
  };
  return `${fmt(used)} of ${fmt(limit)} used`;
}
