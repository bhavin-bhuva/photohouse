import type Stripe from "stripe";
import type { UsageInvoice } from "@/generated/prisma/client";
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
  const billedMonth = start.toISOString().slice(0, 7);
  const daysInMonth = (end.getTime() - start.getTime()) / 86400000;
  const { FREE: freeBytes } = await getPlanStorageLimits();
  const day = { gte: start, lt: end };
  const users = await db.subscription.findMany({
    where: {
      stripeSubscriptionId: null,
      stripeCustomerId: { startsWith: "cus_", not: { startsWith: "cus_pending_" } },
      user: { storageSnapshots: { some: { day } } },
    },
    select: { userId: true, stripeCustomerId: true },
  });
  const counts = { invoiced: 0, skipped: 0, failed: 0, stuck: 0 };
  const work = users.map(({ userId, stripeCustomerId }) => ({
    userId, customer: stripeCustomerId, month: billedMonth,
  }));
  const outstanding = await db.usageInvoice.findMany({
    where: { month: { lte: billedMonth }, status: { in: ["FAILED", "PENDING"] } },
    select: { userId: true, month: true, status: true, user: { select: { subscription: true } } },
  });
  const scheduled = new Set(users.map(u => u.userId));
  for (const { userId, month, status, user } of outstanding) {
    if (month === billedMonth && scheduled.has(userId)) continue;
    const sub = user.subscription;
    if (status === "PENDING") {
      console.error("[bill-storage] stuck", userId, month);
      counts.stuck++;
    } else if (sub && !sub.stripeSubscriptionId && /^cus_(?!pending_).+/.test(sub.stripeCustomerId)) {
      work.push({ userId, month, customer: sub.stripeCustomerId });
    }
  }
  for (const { userId, customer, month } of work) {
    const where = { userId_month: { userId, month } };
    let row = await db.usageInvoice.findUnique({ where });
    const retry = row?.status === "FAILED";
    if (row?.status === "PENDING") {
      console.error("[bill-storage] stuck", userId, month);
      counts.stuck++;
      continue;
    }
    if (row) {
      // Claim retries atomically and preserve the originally quoted amount.
      const claim = await db.usageInvoice.updateMany({
        where: { id: row.id, status: "FAILED" }, data: { status: "PENDING" },
      });
      if (!claim.count) { counts.skipped++; continue; }
    } else {
      const snapshots = await db.storageSnapshot.findMany({
        where: { userId, day }, select: { bytes: true },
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
    let invoiceId;
    try {
      invoiceId = await prepareInvoice(row, customer, retry);
    } catch (err) {
      console.error("[bill-storage]", userId, month, err);
      await db.usageInvoice.update({ where, data: { status: "FAILED" } });
      counts.failed++;
      continue;
    }
    try {
      await db.usageInvoice.update({ where, data: { status: "INVOICED", stripeInvoiceId: invoiceId } });
      counts.invoiced++;
    } catch (err) {
      // Stripe already created the invoice. Leave PENDING for reconciliation.
      console.error("[bill-storage]", userId, month, invoiceId, err);
      counts.failed++;
    }
  }
  return NextResponse.json(counts, { status: counts.failed || counts.stuck ? 500 : 200 });
}

async function prepareInvoice(row: UsageInvoice, customer: string, retry: boolean) {
  const { userId, month, currency, amountMinor } = row;
  const key = `payg-${userId}-${month}`;
  let invoice: Stripe.Invoice | null = row.stripeInvoiceId ? await stripe.invoices.retrieve(row.stripeInvoiceId) : null;
  // Recover a draft even if Stripe accepted creation but the response was lost.
  if (!invoice && retry) {
    for await (const candidate of stripe.invoices.list({ customer, limit: 100 })) {
      if (candidate.metadata?.userId === userId && candidate.metadata.month === month) {
        invoice = candidate;
        break;
      }
    }
  }
  if (!invoice) {
    invoice = await stripe.invoices.create({
      customer, currency, collection_method: "charge_automatically", auto_advance: false,
      pending_invoice_items_behavior: "exclude", metadata: { userId, month },
    }, { idempotencyKey: key + "-invoice" });
  }
  if (invoice.customer !== customer || invoice.currency !== currency ||
      invoice.metadata?.userId !== userId || invoice.metadata.month !== month) {
    throw new Error("Invoice does not match billing record");
  }
  if (!row.stripeInvoiceId) {
    await db.usageInvoice.update({ where: { id: row.id }, data: { stripeInvoiceId: invoice.id } });
  }
  if (invoice.status === "draft" && !invoice.lines.data.length) {
    const average = (Number(row.averageBytes) / GB).toFixed(4);
    await stripe.invoiceItems.create({
      customer, invoice: invoice.id, amount: amountMinor, currency,
      description: `Storage ${month}: average ${average} billable GB`,
    }, { idempotencyKey: key + "-item" });
    invoice = await stripe.invoices.retrieve(invoice.id);
  }
  if (invoice.total !== amountMinor || invoice.lines.data.length !== 1 || invoice.lines.has_more) {
    throw new Error(`Unexpected invoice total or items for ${invoice.id}`);
  }
  if (invoice.status === "draft") {
    await stripe.invoices.update(invoice.id, { auto_advance: true });
  } else if (invoice.status !== "open" && invoice.status !== "paid") {
    throw new Error(`Unexpected invoice status for ${invoice.id}`);
  }
  return invoice.id;
}
