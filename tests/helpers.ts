import { eq, desc, and, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import * as s from "@/lib/db/schema";
import { handleInbound } from "@/lib/bot/engine";
import { getBusiness } from "@/lib/business";
import type { OutMessage } from "@/lib/whatsapp/types";

export async function makeBusiness() {
  await db.execute(sql`TRUNCATE businesses RESTART IDENTITY CASCADE`);
  const [b] = await db.insert(s.businesses).values({ name: "Peluquería Test", slug: "t-" + Math.random().toString(36).slice(2), timezone: "Europe/Madrid", onboarded: true, contactPhone: "931000000" }).returning();
  const [corte, tinte] = await db.insert(s.services).values([
    { businessId: b.id, name: "Corte mujer", durationMin: 45, priceCents: 2800, sort: 1 },
    { businessId: b.id, name: "Tinte", durationMin: 90, priceCents: 4500, bufferMin: 15, sort: 2 },
  ]).returning();
  const [marta, javi] = await db.insert(s.staff).values([
    { businessId: b.id, name: "Marta", sort: 1 },
    { businessId: b.id, name: "Javi", sort: 2, serviceIds: [corte.id] },
  ]).returning();
  const hours = [];
  for (const st of [marta, javi]) for (let wd = 1; wd <= 6; wd++) {
    hours.push({ businessId: b.id, staffId: st.id, weekday: wd, startTime: "09:00", endTime: "14:00" });
    hours.push({ businessId: b.id, staffId: st.id, weekday: wd, startTime: "16:00", endTime: "20:00" });
  }
  await db.insert(s.workingHours).values(hours);
  return { b: await getBusiness(b.id), corte, tinte, marta, javi };
}

/** Simula a un cliente escribiendo o pulsando un botón y devuelve las respuestas del bot. */
export async function say(businessId: number, from: string, input: string | { reply: string }) {
  const b = await getBusiness(businessId);
  const r = await handleInbound(b, typeof input === "string" ? { from, text: input } : { from, replyId: input.reply });
  return r.replies;
}

export function ids(m: OutMessage | undefined): string[] {
  if (!m) return [];
  if (m.kind === "buttons" || m.kind === "template") return m.buttons.map((b) => b.id);
  if (m.kind === "list") return m.sections.flatMap((s) => s.rows.map((r) => r.id));
  return [];
}

export async function lastOut(businessId: number, phone: string) {
  const [m] = await db.select().from(s.messages).where(and(eq(s.messages.businessId, businessId), eq(s.messages.phone, phone), eq(s.messages.direction, "out"))).orderBy(desc(s.messages.id)).limit(1);
  return m;
}
