import { and, asc, eq, gte, lt, inArray } from "drizzle-orm";
import { db } from "../db";
import { appointments, customers, freedSlots, services, staff, waitlistEntries, type Business } from "../db/schema";
import { addDaysIso, startOfLocalDay } from "../time";

export async function appointmentsBetween(businessId: number, from: Date, to: Date) {
  return db
    .select({ appt: appointments, customer: customers, service: services, staff: staff })
    .from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .innerJoin(services, eq(services.id, appointments.serviceId))
    .innerJoin(staff, eq(staff.id, appointments.staffId))
    .where(and(eq(appointments.businessId, businessId), gte(appointments.startAt, from), lt(appointments.startAt, to)))
    .orderBy(asc(appointments.startAt));
}

export async function dayAppointments(b: Business, dateIso: string) {
  return appointmentsBetween(b.id, startOfLocalDay(dateIso, b.timezone), startOfLocalDay(addDaysIso(dateIso, 1), b.timezone));
}

export async function dayFreedSlots(b: Business, dateIso: string) {
  const slots = await db.select({ slot: freedSlots, staff: staff }).from(freedSlots).innerJoin(staff, eq(staff.id, freedSlots.staffId))
    .where(and(eq(freedSlots.businessId, b.id), eq(freedSlots.status, "offering"),
      gte(freedSlots.startAt, startOfLocalDay(dateIso, b.timezone)), lt(freedSlots.startAt, startOfLocalDay(addDaysIso(dateIso, 1), b.timezone))));
  const ids = slots.map((s) => s.slot.id);
  const offers = ids.length
    ? await db.select({ e: waitlistEntries, c: customers }).from(waitlistEntries).innerJoin(customers, eq(customers.id, waitlistEntries.customerId))
      .where(and(inArray(waitlistEntries.offerSlotId, ids), eq(waitlistEntries.status, "offered")))
    : [];
  return slots.map((s) => ({ ...s, offer: offers.find((o) => o.e.offerSlotId === s.slot.id) ?? null }));
}
