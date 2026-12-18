import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-cron-secret");
  if (!secret || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  const users = await db.subscription.findMany({
    where: { planTier: "PAY_AS_YOU_GO" }, select: { userId: true },
  });
  const counts = { snapshots: 0, failed: 0 };
  for (const { userId } of users) {
    try {
      const aggregate = await db.photo.aggregate({
        where: { event: { userId }, status: "READY" }, _sum: { size: true },
      });
      const bytes = BigInt(aggregate._sum.size ?? 0);
      await db.storageSnapshot.upsert({
        where: { userId_day: { userId, day } },
        create: { userId, day, bytes }, update: { bytes },
      });
      counts.snapshots++;
    } catch (err) {
      console.error("[snapshot-storage]", userId, err);
      counts.failed++;
    }
  }
  return NextResponse.json(counts, { status: counts.failed ? 500 : 200 });
}
