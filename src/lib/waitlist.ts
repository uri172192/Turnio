import { and, asc, eq, inArray, lt, lte, sql as dsql } from "drizzle-orm";
import { db } from "./db";
import { customers, freedSlots, services, staff, waitlistEntries, type Appointment, type Business, type FreedSlot } from "./db/schema";
import { getBusiness, logActivity, settingsOf, staffDoesService } from "./business";
import { isSlotFree } from "./availability";
import { createAppointment, getAppointmentDetail, SlotTakenError } from "./appointments";
import { firstName } from "./customers";
import { addDaysIso, isoDate, local, now as clock, whenPhrase, hhmm } from "./time";
import { sendMessage } from "./whatsapp/client";
import { renderTemplate, TEMPLATES } from "./whatsapp/templates";
import { bookingConfirmedMessages } from "./bot/texts";

const MIN = 60_000;

export function partOfDayOf(d: Date, tz: string): "morning" | "afternoon" {
  return local(d, tz).hour < 14 ? "morning" : "afternoon";
}

export async function joinWaitlist(input: { businessId: number; customerId: number; serviceId: number; staffId: number | null; date: string; partOfDay: "morning" | "afternoon" | "any" }) {
  const [dup] = await db.select().from(waitlistEntries).where(and(
    eq(waitlistEntries.businessId, input.businessId), eq(waitlistEntries.customerId, input.customerId),
    eq(waitlistEntries.serviceId, input.serviceId), eq(waitlistEntries.date, input.date),
    inArray(waitlistEntries.status, ["waiting", "offered"]),
  ));
  if (dup) {
    const [u] = await db.update(waitlistEntries).set({ partOfDay: input.partOfDay, staffId: input.staffId }).where(eq(waitlistEntries.id, dup.id)).returning();
    return u;
  }
  const [e] = await db.insert(waitlistEntries).values(input).returning();
  return e;
}

/** Se llama al cancelar o mover una cita: guarda el hueco y lo ofrece al primero de la lista. */
export async function onSlotFreed(b: Business, appt: Pick<Appointment, "id" | "staffId" | "startAt" | "endAt">) {
  const st = settingsOf(b);
  const t = clock();
  if (!st.waitlistEnabled || appt.startAt.getTime() <= t.getTime() + 10 * MIN) return null;
  const releaseAt = new Date(Math.min(t.getTime() + st.waitlistReleaseMinutes * MIN, appt.startAt.getTime()));
  // ¿Hay alguien que encaje? Si no, el hueco vuelve directamente a la agenda.
  const [slot] = await db.insert(freedSlots).values({
    businessId: b.id, staffId: appt.staffId, startAt: appt.startAt, endAt: appt.endAt,
    sourceAppointmentId: appt.id, releaseAt,
  }).returning();
  await offerNext(slot.id);
  return slot;
}

/** Hueco creado a mano desde el panel para ofrecérselo a una persona concreta. */
export async function offerManually(businessId: number, entryId: number, staffId: number, start: Date) {
  const b = await getBusiness(businessId);
  const [e] = await db.select().from(waitlistEntries).where(and(eq(waitlistEntries.id, entryId), eq(waitlistEntries.businessId, businessId)));
  const [svc] = await db.select().from(services).where(eq(services.id, e.serviceId));
  const [stf] = await db.select().from(staff).where(eq(staff.id, staffId));
  if (!(await isSlotFree(b, svc, stf, start, isoDate(start, b.timezone), { ignoreNotice: true }))) throw new SlotTakenError();
  const st = settingsOf(b);
  const [slot] = await db.insert(freedSlots).values({
    businessId, staffId, startAt: start, endAt: new Date(start.getTime() + svc.durationMin * MIN),
    releaseAt: new Date(Math.min(clock().getTime() + st.waitlistReleaseMinutes * MIN, start.getTime())),
  }).returning();
  await sendOffer(b, slot, e.id);
  return slot;
}

async function matchingEntries(b: Business, slot: FreedSlot) {
  const tz = b.timezone;
  const date = isoDate(slot.startAt, tz);
  const pod = partOfDayOf(slot.startAt, tz);
  const rows = await db
    .select({ e: waitlistEntries, c: customers })
    .from(waitlistEntries)
    .innerJoin(customers, eq(customers.id, waitlistEntries.customerId))
    .where(and(eq(waitlistEntries.businessId, b.id), eq(waitlistEntries.status, "waiting"), eq(waitlistEntries.date, date)))
    .orderBy(asc(waitlistEntries.createdAt), asc(waitlistEntries.id));
  const [stf] = await db.select().from(staff).where(eq(staff.id, slot.staffId));
  const out: typeof rows = [];
  for (const r of rows) {
    if (r.c.blocked) continue;
    if (r.e.declinedSlotIds.includes(slot.id)) continue;
    if (r.e.staffId && r.e.staffId !== slot.staffId) continue;
    if (r.e.partOfDay !== "any" && r.e.partOfDay !== pod) continue;
    if (!staffDoesService(stf, r.e.serviceId)) continue;
    const [svc] = await db.select().from(services).where(eq(services.id, r.e.serviceId));
    if (!svc) continue;
    if (!(await isSlotFree(b, svc, stf, slot.startAt, date, { allowHeldSlotId: slot.id, ignoreNotice: true }))) continue;
    out.push(r);
  }
  return out;
}

async function releaseSlot(slot: FreedSlot, why: string) {
  await db.update(freedSlots).set({ status: "released" }).where(and(eq(freedSlots.id, slot.id), eq(freedSlots.status, "offering")));
  await db.update(waitlistEntries).set({ status: "waiting", offerSlotId: null, offerExpiresAt: null })
    .where(and(eq(waitlistEntries.offerSlotId, slot.id), eq(waitlistEntries.status, "offered")));
  const b = await getBusiness(slot.businessId);
  await logActivity(slot.businessId, "slot_released", `Hueco de las ${hhmm(slot.startAt, b.timezone)} libre en la agenda (${why}).`, { slotId: slot.id });
}

/** Ofrece el hueco al siguiente de la lista, o lo libera si no queda nadie. */
export async function offerNext(slotId: number) {
  const [slot] = await db.select().from(freedSlots).where(eq(freedSlots.id, slotId));
  if (!slot || slot.status !== "offering") return null;
  const t = clock();
  if (t >= slot.releaseAt || slot.startAt.getTime() <= t.getTime()) {
    await releaseSlot(slot, "nadie lo aceptó a tiempo");
    return null;
  }
  // Solo una oferta activa por hueco.
  const [active] = await db.select().from(waitlistEntries).where(and(eq(waitlistEntries.offerSlotId, slot.id), eq(waitlistEntries.status, "offered")));
  if (active) return active;
  const b = await getBusiness(slot.businessId);
  const [next] = await matchingEntries(b, slot);
  if (!next) {
    await releaseSlot(slot, "nadie en la lista de espera para esa hora");
    return null;
  }
  return sendOffer(b, slot, next.e.id);
}

async function sendOffer(b: Business, slot: FreedSlot, entryId: number) {
  const st = settingsOf(b);
  const t = clock();
  const urgent = slot.startAt.getTime() - t.getTime() < 3 * 60 * MIN;
  const minutes = urgent ? st.waitlistOfferMinutesUrgent : st.waitlistOfferMinutes;
  const [e] = await db.update(waitlistEntries)
    .set({ status: "offered", offerSlotId: slot.id, offerExpiresAt: new Date(t.getTime() + minutes * MIN) })
    .where(eq(waitlistEntries.id, entryId)).returning();
  const [c] = await db.select().from(customers).where(eq(customers.id, e.customerId));
  const [svc] = await db.select().from(services).where(eq(services.id, e.serviceId));
  const [stf] = await db.select().from(staff).where(eq(staff.id, slot.staffId));
  const def = TEMPLATES.waitlistOffer;
  const params = [firstName(c.name) || "hola", whenPhrase(slot.startAt, b.timezone), `${svc.name} con ${stf.name}`, b.name, String(minutes)];
  await sendMessage(b, c.phone, {
    kind: "template", name: def.name, language: def.language, params,
    buttons: [{ id: `wl_yes:${e.id}:${slot.id}`, title: def.buttons[0] }, { id: `wl_no:${e.id}:${slot.id}`, title: def.buttons[1] }],
    preview: renderTemplate(def, params),
  }, { customerId: c.id, author: "system" });
  await logActivity(b.id, "offer_sent", `Oferta del hueco de las ${hhmm(slot.startAt, b.timezone)} enviada a ${c.name || c.phone}. Caduca en ${minutes} min.`, { slotId: slot.id, entryId: e.id });
  return e;
}

export type AcceptResult = { ok: true; appointmentId: number } | { ok: false; reason: "taken" | "not_found" };

/**
 * El primero que acepta se queda la cita. El hueco se bloquea con FOR UPDATE,
 * así que si dos aceptan a la vez gana el primero en llegar.
 */
export async function acceptOffer(entryId: number, slotId: number): Promise<AcceptResult> {
  const res = await db.transaction(async (tx) => {
    const [slot] = await tx.select().from(freedSlots).where(eq(freedSlots.id, slotId)).for("update");
    const [e] = await tx.select().from(waitlistEntries).where(eq(waitlistEntries.id, entryId)).for("update");
    if (!slot || !e) return { ok: false as const, reason: "not_found" as const };
    if (slot.status !== "offering") return { ok: false as const, reason: "taken" as const };
    const b = await getBusiness(slot.businessId, tx);
    try {
      const appt = await createAppointment({
        business: b, customerId: e.customerId, staffId: slot.staffId, serviceId: e.serviceId, start: slot.startAt,
        source: "waitlist", status: "confirmed", check: "hours", slotOpts: { allowHeldSlotId: slot.id },
      }, tx);
      await tx.update(freedSlots).set({ status: "filled", filledAppointmentId: appt.id }).where(eq(freedSlots.id, slot.id));
      await tx.update(waitlistEntries).set({ status: "accepted", offerExpiresAt: null }).where(eq(waitlistEntries.id, e.id));
      return { ok: true as const, appointmentId: appt.id };
    } catch (err) {
      if (err instanceof SlotTakenError) return { ok: false as const, reason: "taken" as const };
      throw err;
    }
  });
  if (!res.ok) {
    // Sigue en la lista para otros huecos.
    await db.update(waitlistEntries).set({ status: "waiting", offerSlotId: null, offerExpiresAt: null, declinedSlotIds: dsql`array_append(${waitlistEntries.declinedSlotIds}, ${slotId})` })
      .where(and(eq(waitlistEntries.id, entryId), inArray(waitlistEntries.status, ["offered", "waiting"])));
    return res;
  }
  const d = (await getAppointmentDetail(res.appointmentId))!;
  const b = await getBusiness(d.appt.businessId);
  await logActivity(b.id, "slot_recovered", `Hueco de las ${hhmm(d.appt.startAt, b.timezone)} recuperado: aceptado por ${d.customer.name || d.customer.phone}.`, { appointmentId: d.appt.id, slotId });
  for (const m of bookingConfirmedMessages(b, d)) await sendMessage(b, d.customer.phone, m, { customerId: d.customer.id });
  return res;
}

export async function declineOffer(entryId: number, slotId: number) {
  await db.update(waitlistEntries).set({
    status: "waiting", offerSlotId: null, offerExpiresAt: null,
    declinedSlotIds: dsql`array_append(${waitlistEntries.declinedSlotIds}, ${slotId})`,
  }).where(and(eq(waitlistEntries.id, entryId), eq(waitlistEntries.offerSlotId, slotId)));
  await offerNext(slotId);
}

/** Trabajo periódico: ofertas caducadas, huecos que vuelven a la agenda y entradas pasadas. */
export async function processWaitlistTimers(ref: Date = clock()) {
  const expired = await db.select().from(waitlistEntries).where(and(eq(waitlistEntries.status, "offered"), lte(waitlistEntries.offerExpiresAt, ref)));
  for (const e of expired) {
    const slotId = e.offerSlotId!;
    await db.update(waitlistEntries).set({
      status: "waiting", offerSlotId: null, offerExpiresAt: null,
      declinedSlotIds: dsql`array_append(${waitlistEntries.declinedSlotIds}, ${slotId})`,
    }).where(eq(waitlistEntries.id, e.id));
    const [c] = await db.select().from(customers).where(eq(customers.id, e.customerId));
    const b = await getBusiness(e.businessId);
    const [slot] = await db.select().from(freedSlots).where(eq(freedSlots.id, slotId));
    if (slot) await logActivity(b.id, "offer_expired", `La oferta de las ${hhmm(slot.startAt, b.timezone)} a ${c?.name || "cliente"} caducó sin respuesta.`, { entryId: e.id });
    await offerNext(slotId);
  }
  const toRelease = await db.select().from(freedSlots).where(and(eq(freedSlots.status, "offering"), lte(freedSlots.releaseAt, ref)));
  for (const s of toRelease) await releaseSlot(s, "nadie lo aceptó en 1 h");
  // Entradas de días ya pasados
  const businesses = new Map<number, Business>();
  const stale = await db.select().from(waitlistEntries).where(and(eq(waitlistEntries.status, "waiting"), lt(waitlistEntries.date, addDaysIso(isoDate(ref, "UTC"), 1))));
  for (const e of stale) {
    const b = businesses.get(e.businessId) ?? (await getBusiness(e.businessId));
    businesses.set(b.id, b);
    if (e.date < isoDate(ref, b.timezone)) await db.update(waitlistEntries).set({ status: "expired" }).where(eq(waitlistEntries.id, e.id));
  }
  return { expiredOffers: expired.length, released: toRelease.length };
}
