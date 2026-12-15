import Stripe from "stripe";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { businesses } from "./db/schema";

export function stripe() {
  const key = process.env.STRIPE_SECRET_KEY;
  return key ? new Stripe(key) : null;
}

export function priceFor(plan: "solo" | "equipo") {
  return plan === "solo" ? process.env.STRIPE_PRICE_SOLO : process.env.STRIPE_PRICE_EQUIPO;
}

export function planForPrice(priceId: string | undefined): "solo" | "equipo" | null {
  if (!priceId) return null;
  if (priceId === process.env.STRIPE_PRICE_SOLO) return "solo";
  if (priceId === process.env.STRIPE_PRICE_EQUIPO) return "equipo";
  return null;
}

/** Aplica el estado de una suscripción de Stripe al negocio. */
export async function syncSubscription(sub: Stripe.Subscription) {
  const businessId = Number(sub.metadata?.businessId);
  if (!businessId) return;
  const plan = planForPrice(sub.items.data[0]?.price?.id);
  const active = ["active", "trialing", "past_due"].includes(sub.status);
  await db.update(businesses).set({
    stripeSubscriptionId: sub.id,
    stripeCustomerId: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
    subscriptionStatus: sub.status,
    ...(active && plan ? { plan } : {}),
    ...(!active ? { plan: "trial", trialEndsAt: new Date() } : {}),
  }).where(eq(businesses.id, businessId));
}
