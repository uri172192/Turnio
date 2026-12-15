import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { conversations, customers, messages } from "@/lib/db/schema";
import { handleInbound } from "@/lib/bot/engine";
import { normalizePhone } from "@/lib/customers";
import { chatMessages } from "@/lib/queries/chat";
import { runTick } from "@/lib/jobs";
import { sendReminderNow, upcomingReminders } from "@/lib/reminders";
import { modeFor } from "@/lib/whatsapp/client";
import { hhmm, isoDate } from "@/lib/time";

/** Simulador: hace de cliente de WhatsApp contra el mismo motor que usa el webhook. */
export async function GET(req: Request) {
  const s = await currentUser();
  if (!s) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const phone = normalizePhone(new URL(req.url).searchParams.get("phone") ?? "");
  const b = s.business;
  const [msgs, rem] = await Promise.all([phone ? chatMessages(b, phone) : [], upcomingReminders(b.id, 15)]);
  return NextResponse.json({
    messages: msgs,
    reminders: rem.map((r) => ({ id: r.id, kind: r.kind, when: `${isoDate(r.scheduledAt, b.timezone).slice(5).split("-").reverse().join("/")} ${hhmm(r.scheduledAt, b.timezone)}`, appt: `${isoDate(r.startAt, b.timezone).slice(5).split("-").reverse().join("/")} ${hhmm(r.startAt, b.timezone)}`, customer: r.customer || r.phone, phone: r.phone })),
    mode: modeFor(b),
  });
}

export async function POST(req: Request) {
  const s = await currentUser();
  if (!s) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const body = (await req.json()) as { action?: string; phone?: string; text?: string; replyId?: string; replyTitle?: string; reminderId?: number };
  const b = s.business;
  if (body.action === "tick") return NextResponse.json(await runTick());
  if (body.action === "reminder" && body.reminderId) return NextResponse.json(await sendReminderNow(b.id, body.reminderId));
  const phone = normalizePhone(body.phone ?? "");
  if (phone.length < 9) return NextResponse.json({ error: "Teléfono no válido" }, { status: 400 });
  if (body.action === "reset") {
    if (modeFor(b) !== "simulated") return NextResponse.json({ error: "Solo en modo simulado" }, { status: 400 });
    await db.delete(messages).where(and(eq(messages.businessId, b.id), eq(messages.phone, phone)));
    const [c] = await db.select().from(customers).where(and(eq(customers.businessId, b.id), eq(customers.phone, phone)));
    if (c) await db.delete(conversations).where(eq(conversations.customerId, c.id));
    return NextResponse.json({ ok: true });
  }
  const r = await handleInbound(b, { from: phone, text: body.text, replyId: body.replyId, replyTitle: body.replyTitle, profileName: "Cliente de prueba" });
  return NextResponse.json({ ok: true, step: r.step });
}
