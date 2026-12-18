import Stripe from "stripe";
import { db } from "@/lib/db";

// Created on first use, not at import: `next build` imports this module while
// collecting page data, and the secret key is only present at runtime.
let _stripe: Stripe | null = null;
function getStripe(): Stripe {
  if (!_stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
    if (!key.startsWith("sk_test_") && process.env.STRIPE_LIVE_OK !== "true") throw new Error("Stripe test key required");
    _stripe = new Stripe(key, { typescript: true });
  }
  return _stripe;
}

export const stripe = new Proxy({} as Stripe, {
  get: (_target, prop) => Reflect.get(getStripe(), prop),
});

// Warn once at startup if no active paid plans are configured in the DB
if (typeof process !== "undefined") {
  db.stripePlan
    .count({ where: { isActive: true, tier: { not: "FREE" } } })
    .then((count) => {
      if (count === 0) {
        console.warn(
          "[WARN] No active Stripe plans found in database. Run db:seed or configure plans in /admin/plans"
        );
      }
    })
    .catch(() => {
      // Silently ignore — DB may not be available during build
    });
}
