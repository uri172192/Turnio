import { NextResponse, after } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { businesses, messages, type Business } from "@/lib/db/schema";
import { parseWebhook } from "@/lib/whatsapp/webhook";
import { verifySignature } from "@/lib/whatsapp/client";
import { handleInbound } from "@/lib/bot/engine";
import { updateDeliveryStatus } from "@/lib/reminders";

/** Verificación del webhook desde el panel de Meta (hub.challenge). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const ok = u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === process.env.WHATSAPP_VERIFY_TOKEN && !!process.env.WHATSAPP_VERIFY_TOKEN;
  return ok ? new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 }) : new Response("Forbidden", { status: 403 });
}

async function businessFor(phoneNumberId: string): Promise<Business | null> {
  const [b] = await db.select().from(businesses).where(eq(businesses.waPhoneNumberId, phoneNumberId));
  if (b) return b;
  // Un solo número configurado por variables de entorno: se asigna al negocio indicado.
  if (phoneNumberId && phoneNumberId === process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_DEFAULT_BUSINESS_ID) {
    const [d] = await db.select().from(businesses).where(eq(businesses.id, Number(process.env.WHATSAPP_DEFAULT_BUSINESS_ID)));
    return d ?? null;
  }
  return null;
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Firma no válida", { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return new Response("JSON no válido", { status: 400 }); }
  const parsed = parseWebhook(body);
  // Meta quiere un 200 rápido; el trabajo sigue después de responder.
  after(async () => {
    for (const s of parsed.statuses) {
      await updateDeliveryStatus(s.waMessageId, s.status, s.error);
      await db.update(messages).set({ status: s.status }).where(eq(messages.waMessageId, s.waMessageId));
    }
    for (const { phoneNumberId, msg } of parsed.inbound) {
      const b = await businessFor(phoneNumberId);
      if (!b) { console.warn("[webhook] número sin negocio:", phoneNumberId); continue; }
      if (msg.waMessageId) {
        const [dup] = await db.select({ id: messages.id }).from(messages).where(eq(messages.waMessageId, msg.waMessageId));
        if (dup) continue; // Meta puede reenviar el mismo evento
      }
      try { await handleInbound(b, msg); } catch (e) { console.error("[webhook]", e); }
    }
  });
  return NextResponse.json({ ok: true });
}
