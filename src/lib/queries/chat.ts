import { and, desc, eq } from "drizzle-orm";
import { db } from "../db";
import { messages, type Business } from "../db/schema";
import { hhmm, isoDate, now } from "../time";
import type { Msg } from "@/components/Bubble";

export async function chatMessages(b: Business, phone: string, limit = 200): Promise<Msg[]> {
  const rows = await db.select().from(messages).where(and(eq(messages.businessId, b.id), eq(messages.phone, phone))).orderBy(desc(messages.id)).limit(limit);
  const today = isoDate(now(), b.timezone);
  return rows.reverse().map((m) => ({
    id: m.id, direction: m.direction, author: m.author, kind: m.kind, body: m.body, payload: m.payload, status: m.status,
    time: (isoDate(m.createdAt, b.timezone) === today ? "" : isoDate(m.createdAt, b.timezone).slice(5).split("-").reverse().join("/") + " ") + hhmm(m.createdAt, b.timezone),
  }));
}
