import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { priceFor, stripe } from "@/lib/billing";
import { appUrl } from "@/lib/bot/texts";

export async function POST(req: Request) {
  const s = await currentUser();
  if (!s) return NextResponse.redirect(new URL("/login", req.url), 303);
  const fd = await req.formData();
  const plan = fd.get("plan") === "solo" ? "solo" : "equipo";
  const st = stripe();
  const price = priceFor(plan);
  if (!st || !price) return NextResponse.redirect(new URL("/ajustes?billing=noconfig#plan", req.url), 303);
  const session = await st.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price, quantity: 1 }],
    customer: s.business.stripeCustomerId ?? undefined,
    customer_email: s.business.stripeCustomerId ? undefined : s.user.email,
    automatic_tax: { enabled: process.env.STRIPE_AUTOMATIC_TAX === "true" },
    tax_id_collection: { enabled: true },
    subscription_data: { metadata: { businessId: String(s.business.id) } },
    metadata: { businessId: String(s.business.id) },
    success_url: `${appUrl()}/ajustes?billing=ok#plan`,
    cancel_url: `${appUrl()}/ajustes#plan`,
  });
  return NextResponse.redirect(session.url!, 303);
}
