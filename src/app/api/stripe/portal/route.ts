import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { stripe } from "@/lib/billing";
import { appUrl } from "@/lib/bot/texts";

export async function POST(req: Request) {
  const s = await currentUser();
  if (!s) return NextResponse.redirect(new URL("/login", req.url), 303);
  const st = stripe();
  if (!st || !s.business.stripeCustomerId) return NextResponse.redirect(new URL("/ajustes?billing=noconfig#plan", req.url), 303);
  const portal = await st.billingPortal.sessions.create({ customer: s.business.stripeCustomerId, return_url: `${appUrl()}/ajustes#plan` });
  return NextResponse.redirect(portal.url, 303);
}
