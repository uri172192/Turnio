import { NextResponse } from "next/server";
import { stripe, syncSubscription } from "@/lib/billing";

export async function POST(req: Request) {
  const st = stripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!st || !secret) return NextResponse.json({ error: "Stripe no configurado" }, { status: 400 });
  const body = await req.text();
  let event;
  try {
    event = st.webhooks.constructEvent(body, req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return NextResponse.json({ error: "Firma no válida" }, { status: 400 });
  }
  if (event.type === "checkout.session.completed") {
    const sess = event.data.object;
    if (sess.subscription) await syncSubscription(await st.subscriptions.retrieve(String(sess.subscription)));
  } else if (event.type.startsWith("customer.subscription.")) {
    await syncSubscription(event.data.object as import("stripe").Stripe.Subscription);
  }
  return NextResponse.json({ received: true });
}
