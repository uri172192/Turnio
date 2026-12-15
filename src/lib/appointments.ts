import { and, eq, sql as dsql } from "drizzle-orm";
import { db, type DbOrTx } from "./db";
import { appointments, customers, services, staff, type Appointment, type Business } from "./db/schema";
import { getBusiness, logActivity, settingsOf } from "./business";
import { isSlotFree, type SlotOptions } from "./availability";
import { cancelReminders, scheduleReminders } from "./reminders";
import { firstName } from "./customers";
import { isoDate, now as clock, whenPhrase, hhmm } from "./time";
import { sendMessage } from "./whatsapp/client";
import { renderTemplate, TEMPLATES } from "./whatsapp/templates";
import { onSlotFreed } from "./waitlist";

export class SlotTakenError extends Error {
  constructor(msg = "Esa hora ya no está libre") {
    super(msg);
  }
}

function isOverlapError(e: unknown) {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23P01" || err?.cause?.code === "23P01";
}

export type CreateInput = {
  business: Business;
  customerId: number;
  staffId: number;
  serviceId: number;
  start: Date;
  source: "whatsapp" | "manual" | "waitlist";
  status?: "pending" | "confirmed";
  /** strict: misma regla que el bot. hours: ignora antelación mínima. none: solo evita solapes (forzar). */
  check?: "strict" | "hours" | "none";
  slotOpts?: SlotOptions;
  rescheduledFrom?: number;
};

export async function createAppointment(input: CreateInput, q?: DbOrTx): Promise<Appointment> {
  const run = async (tx: DbOrTx) => {
    const b = input.business;
    const [svc] = await tx.select().from(services).where(and(eq(services.id, input.serviceId), eq(services.businessId, b.id)));
    const [stf] = await tx.select().from(staff).where(and(eq(staff.id, input.staffId), eq(staff.businessId, b.id)));
    if (!svc || !stf) throw new Error("Servicio o profesional no válido");
    const check = input.check ?? "strict";
    if (check !== "none") {
      const ok = await isSlotFree(b, svc, stf, input.start, isoDate(input.start, b.timezone), { ignoreNotice: check === "hours", ...input.slotOpts }, tx);
      if (!ok) throw new SlotTakenError();
    }
    const end = new Date(input.start.getTime() + svc.durationMin * 60_000);
    let appt: Appointment;
    try {
      [appt] = await tx
        .insert(appointments)
        .values({
          businessId: b.id,
          customerId: input.customerId,
          staffId: stf.id,
          serviceId: svc.id,
          startAt: input.start,
          endAt: end,
          status: input.status ?? "pending",
          confirmedAt: input.status === "confirmed" ? clock() : null,
          source: input.source,
          priceCents: svc.priceCents,
          rescheduledFrom: input.rescheduledFrom ?? null,
          icsToken: crypto.randomUUID().replace(/-/g, ""),
        })
        .returning();
    } catch (e) {
      if (isOverlapError(e)) throw new SlotTakenError();
      throw e;
    }
    await scheduleReminders(b, appt, tx);
    return appt;
  };
  if (q) return run(q);
  try {
    return await db.transaction(run);
  } catch (e) {
    if (isOverlapError(e)) throw new SlotTakenError();
    throw e;
  }
}

export async function getAppointmentDetail(id: number, businessId?: number) {
  const [row] = await db
    .select({ appt: appointments, customer: customers, service: services, staff: staff })
    .from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .innerJoin(services, eq(services.id, appointments.serviceId))
    .innerJoin(staff, eq(staff.id, appointments.staffId))
    .where(businessId ? and(eq(appointments.id, id), eq(appointments.businessId, businessId)) : eq(appointments.id, id));
  return row ?? null;
}

/** ¿Puede el cliente cancelar o cambiar todavía? (hasta 2 h antes, configurable) */
export function canCustomerModify(b: Business, appt: Appointment, ref: Date = clock()) {
  const limit = settingsOf(b).cancelLimitHours * 3_600_000;
  return appt.startAt.getTime() - ref.getTime() >= limit;
}

export async function confirmAppointment(id: number) {
  const [a] = await db
    .update(appointments)
    .set({ status: "confirmed", confirmedAt: clock() })
    .where(and(eq(appointments.id, id), eq(appointments.status, "pending")))
    .returning();
  if (a) {
    const d = await getAppointmentDetail(id);
    await logActivity(a.businessId, "confirmed", `${d?.customer.name || "Cliente"} confirmó la cita de las ${hhmm(a.startAt, (await getBusiness(a.businessId)).timezone)}.`, { appointmentId: id });
  }
  return a ?? null;
}

/**
 * Cancela una cita. El hueco queda libre al instante y salta la lista de espera.
 * by = 'business' avisa al cliente con la plantilla de cancelación.
 */
export async function cancelAppointment(id: number, by: "customer" | "business", opts: { notify?: boolean } = {}) {
  const [a] = await db
    .update(appointments)
    .set({ status: "cancelled", cancelledAt: clock(), cancelledBy: by })
    .where(and(eq(appointments.id, id), dsql`${appointments.status} IN ('pending','confirmed')`))
    .returning();
  if (!a) return null;
  await cancelReminders(a.id);
  const b = await getBusiness(a.businessId);
  const d = (await getAppointmentDetail(a.id))!;
  const who = d.customer.name || "Cliente";
  await logActivity(b.id, "cancelled", by === "customer"
    ? `${who} canceló la cita de las ${hhmm(a.startAt, b.timezone)}. Se abre el hueco.`
    : `El negocio canceló la cita de ${who} (${hhmm(a.startAt, b.timezone)}).`, { appointmentId: a.id });
  if (by === "business" && opts.notify !== false) {
    const def = TEMPLATES.cancelledByBusiness;
    const params = [firstName(d.customer.name) || "hola", b.name, whenPhrase(a.startAt, b.timezone).replace(/^el /, "del ").replace(/^hoy/, "de hoy").replace(/^mañana/, "de mañana")];
    await sendMessage(b, d.customer.phone, {
      kind: "template", name: def.name, language: def.language, params,
      buttons: [{ id: "menu:book", title: def.buttons[0] }], preview: renderTemplate(def, params),
    }, { customerId: d.customer.id, author: "system" });
  }
  await onSlotFreed(b, a);
  return a;
}

/**
 * Cambia una cita de hora. La hora antigua se libera solo cuando la nueva queda
 * guardada (todo en una transacción).
 */
export async function rescheduleAppointment(
  id: number,
  newStart: Date,
  newStaffId: number,
  by: "customer" | "business",
  opts: { check?: "strict" | "hours" | "none"; notify?: boolean } = {},
) {
  const old = await getAppointmentDetail(id);
  if (!old || !["pending", "confirmed"].includes(old.appt.status)) throw new Error("La cita ya no está activa");
  const b = await getBusiness(old.appt.businessId);
  const created = await db.transaction(async (tx) => {
    await tx.update(appointments).set({ status: "cancelled", cancelledAt: clock(), cancelledBy: "reschedule" }).where(eq(appointments.id, id));
    await cancelReminders(id, tx);
    return createAppointment(
      {
        business: b,
        customerId: old.appt.customerId,
        staffId: newStaffId,
        serviceId: old.appt.serviceId,
        start: newStart,
        source: old.appt.source,
        status: by === "customer" ? "confirmed" : old.appt.status === "confirmed" ? "confirmed" : "pending",
        check: opts.check ?? (by === "customer" ? "strict" : "hours"),
        slotOpts: { excludeAppointmentId: id },
        rescheduledFrom: id,
      },
      tx,
    );
  });
  // Si el negocio la mueve con tiempo, los recordatorios se rehacen.
  await logActivity(b.id, "rescheduled", `Cita de ${old.customer.name || "cliente"} movida de ${hhmm(old.appt.startAt, b.timezone)} a ${whenPhrase(newStart, b.timezone)}.`, { from: id, to: created.id });
  if (by === "business" && opts.notify !== false) {
    const def = TEMPLATES.changedByBusiness;
    const params = [firstName(old.customer.name) || "hola", b.name, old.service.name, whenPhrase(newStart, b.timezone)];
    await sendMessage(b, old.customer.phone, {
      kind: "template", name: def.name, language: def.language, params,
      buttons: [
        { id: `r_confirm:${created.id}`, title: def.buttons[0] },
        { id: `r_change:${created.id}`, title: def.buttons[1] },
        { id: `r_cancel:${created.id}`, title: def.buttons[2] },
      ],
      preview: renderTemplate(def, params),
    }, { customerId: old.customer.id, author: "system" });
  }
  // El hueco antiguo se ofrece a la lista de espera si ya no lo ocupa la nueva cita.
  const overlaps = created.staffId === old.appt.staffId && created.startAt < old.appt.endAt && created.endAt > old.appt.startAt;
  if (!overlaps) await onSlotFreed(b, old.appt);
  return created;
}

export async function markAttended(id: number, businessId: number) {
  const [a] = await db.select().from(appointments).where(and(eq(appointments.id, id), eq(appointments.businessId, businessId)));
  if (!a) return null;
  if (a.status === "no_show") {
    await db.update(customers).set({ noShowCount: dsql`GREATEST(${customers.noShowCount} - 1, 0)` }).where(eq(customers.id, a.customerId));
  }
  const [u] = await db.update(appointments).set({ status: "attended" }).where(eq(appointments.id, id)).returning();
  await cancelReminders(id);
  return u;
}

export async function markNoShow(id: number, businessId: number) {
  const [a] = await db.select().from(appointments).where(and(eq(appointments.id, id), eq(appointments.businessId, businessId)));
  if (!a || a.status === "no_show") return a ?? null;
  const [u] = await db.update(appointments).set({ status: "no_show" }).where(eq(appointments.id, id)).returning();
  await cancelReminders(id);
  const [c] = await db.update(customers).set({ noShowCount: dsql`${customers.noShowCount} + 1` }).where(eq(customers.id, a.customerId)).returning();
  const b = await getBusiness(businessId);
  if (c.noShowCount === settingsOf(b).noShowFlagThreshold) {
    await logActivity(businessId, "flagged", `${c.name || c.phone} ya acumula ${c.noShowCount} no-shows. Revisa su ficha si quieres bloquear su reserva online.`, { customerId: c.id });
  }
  return u;
}

/** Estado que se muestra en el panel, con «riesgo» calculado. */
export function displayStatus(b: Business, a: Pick<Appointment, "status" | "startAt">, ref: Date = clock()) {
  if (a.status === "pending") {
    const mins = (a.startAt.getTime() - ref.getTime()) / 60_000;
    if (mins <= settingsOf(b).riskMinutes) return "risk" as const;
  }
  return a.status;
}
