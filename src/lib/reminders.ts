import { and, eq, gte, inArray, lte, sql as dsql } from "drizzle-orm";
import { DateTime } from "luxon";
import { db, sql, type DbOrTx } from "./db";
import { appointments, customers, reminders, services, staff, type Appointment, type Business, type BusinessSettings } from "./db/schema";
import { getBusiness, settingsOf } from "./business";
import { firstName } from "./customers";
import { now as clock, whenPhrase } from "./time";
import { sendMessage } from "./whatsapp/client";
import { renderTemplate, TEMPLATES } from "./whatsapp/templates";

const H = 3_600_000;

/** Si un aviso cae fuera del horario de envío, se adelanta a las 20:00 (por defecto). */
export function adjustToSendingHours(at: Date, tz: string, st: Pick<BusinessSettings, "quietStart" | "quietEnd" | "quietFallbackHour">) {
  const l = DateTime.fromJSDate(at, { zone: tz });
  const h = l.hour + l.minute / 60;
  if (h < st.quietStart) return l.minus({ days: 1 }).set({ hour: st.quietFallbackHour, minute: 0, second: 0, millisecond: 0 }).toJSDate();
  if (h >= st.quietEnd) return l.set({ hour: st.quietFallbackHour, minute: 0, second: 0, millisecond: 0 }).toJSDate();
  return at;
}

/** Reglas del documento del MVP, como función pura (ver tests/reminders.test.ts). */
export function computeReminderSchedule(start: Date, bookedAt: Date, tz: string, st: BusinessSettings) {
  const out: { kind: "first" | "second"; at: Date }[] = [];
  if (st.reminderFirstEnabled) {
    const raw = new Date(start.getTime() - st.reminderFirstHours * H);
    // Si la cita se reservó hace menos de 24 h, no se envía.
    if (bookedAt.getTime() <= raw.getTime()) {
      const at = adjustToSendingHours(raw, tz, st);
      if (at.getTime() > bookedAt.getTime()) out.push({ kind: "first", at });
    }
  }
  if (st.reminderSecondEnabled) {
    const at = adjustToSendingHours(new Date(start.getTime() - st.reminderSecondHours * H), tz, st);
    const first = out[0]?.at;
    if (at.getTime() > bookedAt.getTime() && at.getTime() < start.getTime() && (!first || at.getTime() > first.getTime())) {
      out.push({ kind: "second", at });
    }
  }
  return out;
}

export async function scheduleReminders(b: Business, appt: Appointment, q: DbOrTx = db, bookedAt: Date = clock()) {
  await cancelReminders(appt.id, q);
  const plan = computeReminderSchedule(appt.startAt, bookedAt, b.timezone, settingsOf(b));
  if (plan.length) {
    await q.insert(reminders).values(plan.map((p) => ({ businessId: b.id, appointmentId: appt.id, kind: p.kind, scheduledAt: p.at })));
  }
  return plan;
}

export async function cancelReminders(appointmentId: number, q: DbOrTx = db) {
  await q.update(reminders).set({ status: "cancelled" }).where(and(eq(reminders.appointmentId, appointmentId), eq(reminders.status, "scheduled")));
}

/** Construye la plantilla de recordatorio para una cita. */
export async function buildReminderMessage(b: Business, appt: Appointment, kind: "first" | "second", ref: Date = clock()) {
  const [row] = await db
    .select({ cname: customers.name, phone: customers.phone, sname: services.name, staffName: staff.name, customerId: customers.id })
    .from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .innerJoin(services, eq(services.id, appointments.serviceId))
    .innerJoin(staff, eq(staff.id, appointments.staffId))
    .where(eq(appointments.id, appt.id));
  const def = kind === "first" ? TEMPLATES.reminderFirst : TEMPLATES.reminderSecond;
  const name = firstName(row.cname) || "hola";
  const when = whenPhrase(appt.startAt, b.timezone, ref);
  const params = kind === "first" ? [name, b.name, when, `${row.sname} con ${row.staffName}`] : [name, b.name, when];
  return {
    to: row.phone,
    customerId: row.customerId,
    message: {
      kind: "template" as const,
      name: def.name,
      language: def.language,
      params,
      buttons: [
        { id: `r_confirm:${appt.id}`, title: def.buttons[0] },
        { id: `r_change:${appt.id}`, title: def.buttons[1] },
        { id: `r_cancel:${appt.id}`, title: def.buttons[2] },
      ],
      preview: renderTemplate(def, params),
    },
  };
}

/** Recordatorios usados este mes (para el cupo del plan). */
export async function remindersUsedThisMonth(b: Business, ref: Date = clock()) {
  const from = DateTime.fromJSDate(ref, { zone: b.timezone }).startOf("month").toJSDate();
  const [r] = await db
    .select({ n: dsql<number>`count(*)::int` })
    .from(reminders)
    .where(and(eq(reminders.businessId, b.id), eq(reminders.status, "sent"), gte(reminders.sentAt, from)));
  return r?.n ?? 0;
}

/**
 * Envía los recordatorios que ya tocan. Seguro para varios workers: cada
 * recordatorio se reclama con FOR UPDATE SKIP LOCKED antes de enviarlo.
 */
export async function processDueReminders(ref: Date = clock()) {
  const claimed = await sql<{ id: number }[]>`
    UPDATE reminders SET status = 'sent', sent_at = ${ref.toISOString()}::timestamptz
    WHERE id IN (
      SELECT id FROM reminders WHERE status = 'scheduled' AND scheduled_at <= ${ref.toISOString()}::timestamptz
      ORDER BY scheduled_at LIMIT 100 FOR UPDATE SKIP LOCKED
    ) RETURNING id`;
  let sent = 0;
  for (const { id } of claimed) {
    const [r] = await db.select().from(reminders).where(eq(reminders.id, id));
    const [appt] = await db.select().from(appointments).where(eq(appointments.id, r.appointmentId));
    const skip = async (why: string) => {
      await db.update(reminders).set({ status: "skipped", error: why, sentAt: null }).where(eq(reminders.id, id));
    };
    if (!appt || !["pending", "confirmed"].includes(appt.status)) { await skip("cita no activa"); continue; }
    if (appt.startAt.getTime() <= ref.getTime()) { await skip("cita ya empezada"); continue; }
    // Si el servidor estuvo parado, no se envían avisos con más de 3 h de retraso.
    if (ref.getTime() - r.scheduledAt.getTime() > 3 * 3_600_000) { await skip("caducado"); continue; }
    // Solo se molesta al cliente cuando falta su confirmación.
    if (appt.status === "confirmed") { await skip("ya confirmada"); continue; }
    const b = await getBusiness(appt.businessId);
    const { to, customerId, message } = await buildReminderMessage(b, appt, r.kind, ref);
    const res = await sendMessage(b, to, message, { customerId, author: "system" });
    await db
      .update(reminders)
      .set(res.ok ? { waMessageId: res.waMessageId, deliveryStatus: "sent" } : { status: "failed", error: res.error ?? "error" })
      .where(eq(reminders.id, id));
    if (res.ok) sent++;
  }
  return { claimed: claimed.length, sent };
}

/** Webhook de estados de Meta: sent → delivered → read / failed. */
export async function updateDeliveryStatus(waMessageId: string, status: string, error?: string) {
  await db.update(reminders).set({ deliveryStatus: status, ...(status === "failed" ? { error: error ?? "failed" } : {}) }).where(eq(reminders.waMessageId, waMessageId));
}

/** Próximos recordatorios programados (para Ajustes y el simulador). */
export async function upcomingReminders(businessId: number, limit = 20) {
  return db
    .select({ id: reminders.id, kind: reminders.kind, scheduledAt: reminders.scheduledAt, appointmentId: reminders.appointmentId, startAt: appointments.startAt, customer: customers.name, phone: customers.phone })
    .from(reminders)
    .innerJoin(appointments, eq(appointments.id, reminders.appointmentId))
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .where(and(eq(reminders.businessId, businessId), eq(reminders.status, "scheduled")))
    .orderBy(reminders.scheduledAt)
    .limit(limit);
}

/** Fuerza que un recordatorio programado se envíe ya (botón del simulador). */
export async function sendReminderNow(businessId: number, reminderId: number) {
  const t = clock();
  await db.update(reminders).set({ scheduledAt: t }).where(and(eq(reminders.id, reminderId), eq(reminders.businessId, businessId), eq(reminders.status, "scheduled")));
  return processDueReminders(t);
}


