import { and, asc, eq, gte, lt } from "drizzle-orm";
import { DateTime } from "luxon";
import { db } from "./db";
import { appointments, reminders, type Business } from "./db/schema";
import { settingsOf } from "./business";
import { now as clock } from "./time";

const rate = (ns: number, att: number) => (ns + att ? ns / (ns + att) : null);

export async function monthResults(b: Business, ref: Date = clock()) {
  const tz = b.timezone;
  const mStart = DateTime.fromJSDate(ref, { zone: tz }).startOf("month");
  const from8w = DateTime.fromJSDate(ref, { zone: tz }).startOf("week").minus({ weeks: 7 });
  const earliest = mStart < from8w ? mStart : from8w;
  const rows = await db.select().from(appointments).where(and(eq(appointments.businessId, b.id), gte(appointments.startAt, earliest.minus({ weeks: 4 }).toJSDate()), lt(appointments.startAt, ref)));
  const [firstRem] = await db.select({ at: reminders.sentAt }).from(reminders).where(and(eq(reminders.businessId, b.id), eq(reminders.status, "sent"))).orderBy(asc(reminders.sentAt)).limit(1);
  const remindersFrom = firstRem?.at ?? null;
  const st = settingsOf(b);

  const inMonth = rows.filter((a) => a.startAt >= mStart.toJSDate());
  const att = inMonth.filter((a) => a.status === "attended").length;
  const ns = inMonth.filter((a) => a.status === "no_show").length;
  const recovered = inMonth.filter((a) => a.source === "waitlist" && a.status !== "cancelled");
  const earlyCancels = inMonth.filter((a) => a.status === "cancelled" && a.cancelledBy === "customer" && a.cancelledAt && a.startAt.getTime() - a.cancelledAt.getTime() >= st.cancelLimitHours * 3_600_000);
  const savedCents = [...recovered, ...earlyCancels].reduce((s, a) => s + a.priceCents, 0);

  // Antes: semanas previas al primer recordatorio enviado (las 2 semanas de prueba).
  const pre = remindersFrom ? rows.filter((a) => a.startAt < remindersFrom && a.startAt >= new Date(remindersFrom.getTime() - 14 * 86_400_000)) : [];
  const baseline = rate(pre.filter((a) => a.status === "no_show").length, pre.filter((a) => a.status === "attended").length);

  const withFirst = await db.select({ a: appointments }).from(reminders).innerJoin(appointments, eq(appointments.id, reminders.appointmentId))
    .where(and(eq(reminders.businessId, b.id), eq(reminders.kind, "first"), eq(reminders.status, "sent"), gte(reminders.sentAt, mStart.toJSDate())));
  const confirmRate = withFirst.length ? withFirst.filter((r) => r.a.confirmedAt).length / withFirst.length : null;

  const created = await db.select({ source: appointments.source }).from(appointments).where(and(eq(appointments.businessId, b.id), gte(appointments.createdAt, mStart.toJSDate())));
  const viaWa = created.length ? created.filter((c) => c.source !== "manual").length / created.length : null;

  const weeks = Array.from({ length: 8 }, (_, i) => {
    const ws = from8w.plus({ weeks: i });
    const we = ws.plus({ weeks: 1 });
    const w = rows.filter((a) => a.startAt >= ws.toJSDate() && a.startAt < we.toJSDate());
    return {
      label: ws.setLocale("es").toFormat("d LLL").replace(".", ""),
      rate: rate(w.filter((a) => a.status === "no_show").length, w.filter((a) => a.status === "attended").length),
      pre: !remindersFrom || ws.toJSDate() < remindersFrom,
    };
  });

  return {
    monthLabel: mStart.setLocale("es").toFormat("LLLL yyyy"),
    noShowRate: rate(ns, att), baseline, noShows: ns, attended: att,
    recovered: recovered.length, savedCents, earlyCancels: earlyCancels.length, confirmRate, viaWa, weeks,
  };
}
