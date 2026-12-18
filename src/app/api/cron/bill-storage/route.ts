import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { stripe } from "@/lib/stripe";
import { billingSettings, computeCharge, GB } from "@/lib/billing";
import { getPlanStorageLimits } from "@/lib/platform-settings";

export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-cron-secret");
  if (!secret || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { pricePerGbMinor } = await billingSettings();
  if (!pricePerGbMinor) return NextResponse.json({ error: "INR price required" }, { status: 409 });

  const now = new Date();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const month = start.toISOString().slice(0, 7);
  const daysInMonth = (end.getTime() - start.getTime()) / 86400000;
  const { FREE: freeBytes } = await getPlanStorageLimits();
  const users = await db.subscription.findMany({
    where: {
      planTier: "PAY_AS_YOU_GO", stripeSubscriptionId: null,
      stripeCustomerId: { startsWith: "cus_", not: { startsWith: "cus_pending_" } },
    },
    select: { userId: true, stripeCustomerId: true },
  });
  const counts = { invoiced: 0, skipped: 0, failed: 0 };
  for (const { userId, stripeCustomerId: customer } of users) {
    const where = { userId_month: { userId, month } };
    let row = await db.usageInvoice.findUnique({ where });
    if (row) {
      // Claim retries atomically and preserve the originally quoted amount.
      const claim = await db.usageInvoice.updateMany({
        where: { id: row.id, status: "FAILED" }, data: { status: "PENDING" },
      });
      if (!claim.count) { counts.skipped++; continue; }
    } else {
      const snapshots = await db.storageSnapshot.findMany({
        where: { userId, day: { gte: start, lt: end } }, select: { bytes: true },
      });
      const charge = computeCharge({
        dailyBytes: snapshots.map(s => s.bytes), daysInMonth, freeBytes, pricePerGbMinor,
      });
      const claim = await db.usageInvoice.createManyAndReturn({
        skipDuplicates: true,
        data: {
          userId, month, status: "PENDING", currency: "inr",
          pricePerGbMinor: String(pricePerGbMinor), amountMinor: charge.amountMinor,
          averageBytes: BigInt(Math.round(charge.billableGbMonths * GB)),
        },
      });
      if (!claim.length) { counts.skipped++; continue; }
      row = claim[0];
    }
    if (row.amountMinor < 50) {
      await db.usageInvoice.update({ where, data: { status: "SKIPPED" } });
      counts.skipped++;
      continue;
    }
    const key = `payg-${userId}-${month}`;
    const average = (Number(row.averageBytes) / GB).toFixed(4);
    let invoice;
    try {
      await stripe.invoiceItems.create({
        customer, amount: row.amountMinor, currency: row.currency,
        description: `Storage ${month}: average ${average} GB above ${Number(freeBytes) / GB} GB free`,
      }, { idempotencyKey: key + "-item" });
      invoice = await stripe.invoices.create({
        customer, collection_method: "charge_automatically", auto_advance: true,
        pending_invoice_items_behavior: "include",
      }, { idempotencyKey: key + "-invoice" });
    } catch (err) {
      console.error("[bill-storage]", userId, month, err);
      await db.usageInvoice.update({ where, data: { status: "FAILED" } });
      counts.failed++;
      continue;
    }
    try {
      await db.usageInvoice.update({ where, data: { status: "INVOICED", stripeInvoiceId: invoice.id } });
      counts.invoiced++;
    } catch (err) {
      // Stripe already created the invoice. Leave PENDING for reconciliation.
      console.error("[bill-storage]", userId, month, invoice.id, err);
      counts.failed++;
    }
  }
  return NextResponse.json(counts);
}
