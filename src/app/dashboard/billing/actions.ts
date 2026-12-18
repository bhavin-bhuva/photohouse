"use server";

import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { billingSettings } from "@/lib/billing";
import { stripe } from "@/lib/stripe";

export async function createPortalSessionAction() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");

  const sub = await db.subscription.findUnique({
    where: { userId: session.user.id },
  });

  // No real Stripe customer yet — send them to upgrade instead
  if (!sub?.stripeCustomerId || sub.stripeCustomerId.startsWith("cus_pending_")) {
    redirect("/pricing");
  }

  const portalSession = await stripe.billingPortal.sessions.create({
    customer: sub.stripeCustomerId,
    return_url: `${process.env.NEXTAUTH_URL}/dashboard/billing`,
  });

  redirect(portalSession.url);
}

export async function startPaygCheckoutAction() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const userId = session.user.id;
  const sub = await db.subscription.findUnique({ where: { userId } });
  if (!sub || sub.stripeSubscriptionId || !(await billingSettings()).pricePerGbMinor) redirect("/pricing");

  let customer = sub.stripeCustomerId;
  if (customer.startsWith("cus_pending_")) {
    const created = await stripe.customers.create({ metadata: { userId } }, {
      idempotencyKey: "payg-customer-" + userId,
    });
    customer = created.id;
  } else if (sub.planTier === "PAY_AS_YOU_GO") {
    redirect("/dashboard/billing");
  }

  const checkout = await stripe.checkout.sessions.create({
    metadata: { previousCustomer: sub.stripeCustomerId },
    mode: "setup", currency: "inr", customer, client_reference_id: userId,
    success_url: `${process.env.NEXTAUTH_URL}/dashboard/billing`,
    cancel_url: `${process.env.NEXTAUTH_URL}/pricing`,
  });
  redirect(checkout.url!);
}
