"use server";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  appointments, businesses, conversations, customers, services, staff, timeOff, waitlistEntries, workingHours, type BusinessSettings,
} from "@/lib/db/schema";
import { activeStaff, logActivity, settingsOf } from "@/lib/business";
import { daySlots } from "@/lib/availability";
import { cancelAppointment, createAppointment, markAttended, markNoShow, rescheduleAppointment, SlotTakenError } from "@/lib/appointments";
import { normalizePhone, upsertCustomer } from "@/lib/customers";
import { atLocal, hhmm, isoDate } from "@/lib/time";
import { sendMessage } from "@/lib/whatsapp/client";
import { offerManually } from "@/lib/waitlist";
import { onSlotFreed } from "@/lib/waitlist";

export type ActionResult = { ok: boolean; error?: string; message?: string };

function fail(e: unknown): ActionResult {
  if (e instanceof SlotTakenError) return { ok: false, error: "Esa hora ya no está libre." };
  console.error(e);
  return { ok: false, error: (e as Error).message || "Algo ha fallado." };
}

function refreshAll() {
  for (const p of ["/hoy", "/agenda", "/espera", "/clientes", "/conversaciones", "/resultados"]) revalidatePath(p);
}

/* ───────── Citas ───────── */

export async function getSlots(serviceId: number, staffId: number | "any", date: string, excludeAppointmentId?: number) {
  const { business } = await requireUser();
  const [svc] = await db.select().from(services).where(and(eq(services.id, serviceId), eq(services.businessId, business.id)));
  if (!svc) return [];
  const all = await activeStaff(business.id);
  const list = staffId === "any" ? all : all.filter((s) => s.id === staffId);
  const slots = await daySlots(business, svc, list, date, { ignoreNotice: true, excludeAppointmentId });
  const names = new Map(all.map((s) => [s.id, s.name]));
  return slots
    .filter((s) => s.start.getTime() > Date.now() - 15 * 60_000)
    .map((s) => ({ iso: s.start.toISOString(), label: hhmm(s.start, business.timezone), staffId: s.staffIds[0], staffName: names.get(s.staffIds[0]) ?? "" }));
}

export async function createManualAppointment(input: {
  phone: string; name: string; serviceId: number; staffId: number; startIso?: string; date?: string; time?: string; force?: boolean;
}): Promise<ActionResult> {
  const { business } = await requireUser();
  try {
    const phone = normalizePhone(input.phone);
    if (phone.length < 9) return { ok: false, error: "Pon un teléfono válido (con prefijo si no es de España)." };
    if (!input.name.trim()) return { ok: false, error: "Pon el nombre del cliente." };
    const start = input.startIso ? new Date(input.startIso) : atLocal(input.date!, input.time!, business.timezone);
    const c = await upsertCustomer(business.id, phone, input.name.trim());
    if (!c.name) await db.update(customers).set({ name: input.name.trim() }).where(eq(customers.id, c.id));
    const a = await createAppointment({
      business, customerId: c.id, staffId: input.staffId, serviceId: input.serviceId, start,
      source: "manual", status: "pending", check: input.force ? "none" : "hours",
    });
    await logActivity(business.id, "manual", `Cita manual: ${input.name.trim()}, ${isoDate(a.startAt, business.timezone)} ${hhmm(a.startAt, business.timezone)}.`, { appointmentId: a.id });
    refreshAll();
    return { ok: true, message: "Cita creada. Recibirá los recordatorios por WhatsApp." };
  } catch (e) {
    return fail(e);
  }
}

async function ownAppt(businessId: number, id: number) {
  const [a] = await db.select().from(appointments).where(and(eq(appointments.id, id), eq(appointments.businessId, businessId)));
  if (!a) throw new Error("Cita no encontrada");
  return a;
}

export async function setAppointmentStatus(id: number, status: "attended" | "no_show"): Promise<ActionResult> {
  const { business } = await requireUser();
  try {
    if (status === "attended") await markAttended(id, business.id);
    else await markNoShow(id, business.id);
    refreshAll();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelByBusiness(id: number, notify: boolean): Promise<ActionResult> {
  const { business } = await requireUser();
  try {
    await ownAppt(business.id, id);
    await cancelAppointment(id, "business", { notify });
    refreshAll();
    return { ok: true, message: notify ? "Cita cancelada y cliente avisado por WhatsApp." : "Cita cancelada." };
  } catch (e) {
    return fail(e);
  }
}

export async function moveAppointment(id: number, staffId: number, startIso: string, notify = true): Promise<ActionResult> {
  const { business } = await requireUser();
  try {
    const a = await ownAppt(business.id, id);
    if (a.startAt.toISOString() === startIso && a.staffId === staffId) return { ok: true };
    await rescheduleAppointment(id, new Date(startIso), staffId, "business", { check: "hours", notify });
    refreshAll();
    return { ok: true, message: notify ? "Cita movida. Hemos avisado al cliente." : "Cita movida." };
  } catch (e) {
    return fail(e);
  }
}

/* ───────── Bloqueos y vacaciones ───────── */

export async function addTimeOff(input: { staffId: number | null; fromDate: string; fromTime: string; toDate: string; toTime: string; reason: string }): Promise<ActionResult> {
  const { business } = await requireUser();
  const start = atLocal(input.fromDate, input.fromTime || "00:00", business.timezone);
  const end = atLocal(input.toDate || input.fromDate, input.toTime || "23:59", business.timezone);
  if (end <= start) return { ok: false, error: "La hora de fin debe ser posterior a la de inicio." };
  if (input.staffId) {
    const [s] = await db.select().from(staff).where(and(eq(staff.id, input.staffId), eq(staff.businessId, business.id)));
    if (!s) return { ok: false, error: "Profesional no válido" };
  }
  await db.insert(timeOff).values({ businessId: business.id, staffId: input.staffId, startAt: start, endAt: end, reason: input.reason });
  refreshAll();
  revalidatePath("/ajustes");
  return { ok: true, message: "Bloqueo guardado. Esas horas ya no se ofrecen por WhatsApp." };
}

export async function deleteTimeOff(id: number): Promise<ActionResult> {
  const { business } = await requireUser();
  await db.delete(timeOff).where(and(eq(timeOff.id, id), eq(timeOff.businessId, business.id)));
  refreshAll();
  revalidatePath("/ajustes");
  return { ok: true };
}

/* ───────── Conversaciones ───────── */

export async function replyToCustomer(customerId: number, text: string): Promise<ActionResult> {
  const { business } = await requireUser();
  const [c] = await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.businessId, business.id)));
  if (!c || !text.trim()) return { ok: false, error: "Mensaje vacío" };
  const [conv] = await db.select().from(conversations).where(eq(conversations.customerId, c.id));
  // WhatsApp solo deja escribir texto libre dentro de las 24 h desde el último mensaje del cliente.
  if (!conv?.lastInboundAt || Date.now() - conv.lastInboundAt.getTime() > 24 * 3600_000) {
    return { ok: false, error: "Han pasado más de 24 h desde su último mensaje: WhatsApp solo permite plantillas aprobadas. Llámale o espera a que escriba." };
  }
  const r = await sendMessage(business, c.phone, { kind: "text", body: text.trim() }, { customerId: c.id, author: "business" });
  await db.update(conversations).set({ needsHuman: false, pausedUntil: new Date(Date.now() + settingsOf(business).humanPauseHours * 3600_000) }).where(eq(conversations.id, conv.id));
  revalidatePath(`/conversaciones/${customerId}`);
  revalidatePath("/conversaciones");
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

export async function returnToBot(customerId: number): Promise<ActionResult> {
  const { business } = await requireUser();
  await db.update(conversations).set({ pausedUntil: null, needsHuman: false, step: "idle", data: {} })
    .where(and(eq(conversations.customerId, customerId), eq(conversations.businessId, business.id)));
  revalidatePath("/conversaciones");
  revalidatePath(`/conversaciones/${customerId}`);
  return { ok: true, message: "El bot vuelve a responder en este chat." };
}

export async function markHandled(customerId: number): Promise<ActionResult> {
  const { business } = await requireUser();
  await db.update(conversations).set({ needsHuman: false }).where(and(eq(conversations.customerId, customerId), eq(conversations.businessId, business.id)));
  revalidatePath("/conversaciones");
  return { ok: true };
}

/* ───────── Lista de espera ───────── */

export async function removeWaitlistEntry(id: number): Promise<ActionResult> {
  const { business } = await requireUser();
  await db.update(waitlistEntries).set({ status: "removed" }).where(and(eq(waitlistEntries.id, id), eq(waitlistEntries.businessId, business.id)));
  revalidatePath("/espera");
  return { ok: true };
}

export async function slotsForEntry(id: number) {
  const { business } = await requireUser();
  const [e] = await db.select().from(waitlistEntries).where(and(eq(waitlistEntries.id, id), eq(waitlistEntries.businessId, business.id)));
  if (!e) return [];
  return getSlots(e.serviceId, e.staffId ?? "any", e.date);
}

export async function offerSlotTo(entryId: number, staffId: number, startIso: string): Promise<ActionResult> {
  const { business } = await requireUser();
  try {
    await offerManually(business.id, entryId, staffId, new Date(startIso));
    revalidatePath("/espera");
    return { ok: true, message: "Oferta enviada por WhatsApp." };
  } catch (e) {
    return fail(e);
  }
}

export async function addWaitlistManual(input: { phone: string; name: string; serviceId: number; staffId: number | null; date: string; partOfDay: "morning" | "afternoon" | "any" }): Promise<ActionResult> {
  const { business } = await requireUser();
  const c = await upsertCustomer(business.id, input.phone, input.name);
  await db.insert(waitlistEntries).values({ businessId: business.id, customerId: c.id, serviceId: input.serviceId, staffId: input.staffId, date: input.date, partOfDay: input.partOfDay });
  revalidatePath("/espera");
  return { ok: true, message: "Añadido a la lista de espera." };
}

/* ───────── Clientes ───────── */

export async function updateCustomer(id: number, input: { name: string; notes: string; blocked: boolean }): Promise<ActionResult> {
  const { business } = await requireUser();
  await db.update(customers).set({ name: input.name.trim(), notes: input.notes, blocked: input.blocked })
    .where(and(eq(customers.id, id), eq(customers.businessId, business.id)));
  revalidatePath(`/clientes/${id}`);
  revalidatePath("/clientes");
  return { ok: true, message: "Ficha guardada." };
}

export async function deleteCustomerData(id: number): Promise<ActionResult> {
  const { business } = await requireUser();
  // Derecho de supresión (RGPD): se anonimiza para no romper las estadísticas.
  await db.update(customers).set({ name: "Cliente eliminado", notes: "", phone: `borrado-${id}`, consentAt: null, blocked: true })
    .where(and(eq(customers.id, id), eq(customers.businessId, business.id)));
  await db.delete(conversations).where(eq(conversations.customerId, id));
  revalidatePath("/clientes");
  return { ok: true, message: "Datos del cliente eliminados." };
}

/* ───────── Ajustes ───────── */

export async function updateBusinessInfo(input: { name: string; address: string; mapsUrl: string; contactPhone: string; timezone: string; welcomeText: string }): Promise<ActionResult> {
  const { business } = await requireUser({ allowNotOnboarded: true });
  if (!input.name.trim()) return { ok: false, error: "El nombre no puede estar vacío." };
  await db.update(businesses).set({
    name: input.name.trim(), address: input.address.trim(), mapsUrl: input.mapsUrl.trim(), contactPhone: input.contactPhone.trim(), timezone: input.timezone || "Europe/Madrid",
    settings: { ...business.settings, welcomeText: input.welcomeText.trim() },
  }).where(eq(businesses.id, business.id));
  revalidatePath("/ajustes");
  return { ok: true, message: "Datos guardados." };
}

export async function updateSettings(patch: Partial<BusinessSettings>): Promise<ActionResult> {
  const { business } = await requireUser();
  const allowed: (keyof BusinessSettings)[] = [
    "reminderFirstEnabled", "reminderFirstHours", "reminderSecondEnabled", "reminderSecondHours", "quietStart", "quietEnd", "quietFallbackHour",
    "riskMinutes", "cancelLimitHours", "waitlistEnabled", "waitlistOfferMinutes", "waitlistOfferMinutesUrgent", "waitlistReleaseMinutes",
    "noShowFlagThreshold", "minNoticeMinutes", "slotStepMinutes", "maxDaysAhead", "humanPauseHours",
  ];
  const clean: Record<string, unknown> = {};
  for (const k of allowed) if (k in patch) clean[k] = patch[k];
  await db.update(businesses).set({ settings: { ...business.settings, ...clean } }).where(eq(businesses.id, business.id));
  revalidatePath("/ajustes");
  return { ok: true, message: "Ajustes guardados. Se aplican a las citas nuevas y a los cambios." };
}

export async function saveService(input: { id?: number; name: string; durationMin: number; price: number; bufferMin: number; active: boolean }): Promise<ActionResult> {
  const { business } = await requireUser({ allowNotOnboarded: true });
  if (!input.name.trim() || !(input.durationMin > 0)) return { ok: false, error: "Pon nombre y duración." };
  const values = { name: input.name.trim(), durationMin: Math.round(input.durationMin), priceCents: Math.round((input.price || 0) * 100), bufferMin: Math.max(0, Math.round(input.bufferMin || 0)), active: input.active };
  if (input.id) await db.update(services).set(values).where(and(eq(services.id, input.id), eq(services.businessId, business.id)));
  else await db.insert(services).values({ ...values, businessId: business.id, sort: 99 });
  revalidatePath("/ajustes");
  return { ok: true, message: "Servicio guardado." };
}

export async function saveStaff(input: { id?: number; name: string; color: string; serviceIds: number[]; active: boolean; hours: { weekday: number; start: string; end: string }[] }): Promise<ActionResult> {
  const { business } = await requireUser({ allowNotOnboarded: true });
  if (!input.name.trim()) return { ok: false, error: "Pon el nombre." };
  const plan = business.plan === "solo" ? 1 : 5;
  if (!input.id && input.active) {
    const current = await activeStaff(business.id);
    if (current.length >= plan) return { ok: false, error: `Tu plan permite ${plan} profesional${plan > 1 ? "es" : ""}. Cambia de plan en Ajustes › Plan.` };
  }
  for (const h of input.hours) if (h.end <= h.start) return { ok: false, error: "Revisa el horario: la hora de fin debe ser posterior a la de inicio." };
  const ownServices = (await db.select({ id: services.id }).from(services).where(eq(services.businessId, business.id))).map((s) => s.id);
  const serviceIds = input.serviceIds.filter((id) => ownServices.includes(id));
  const values = { name: input.name.trim(), color: input.color || "#0E5A5F", serviceIds: serviceIds.length === ownServices.length ? [] : serviceIds, active: input.active };
  let id = input.id;
  if (id) await db.update(staff).set(values).where(and(eq(staff.id, id), eq(staff.businessId, business.id)));
  else [{ id }] = await db.insert(staff).values({ ...values, businessId: business.id, sort: 99 }).returning({ id: staff.id });
  await db.delete(workingHours).where(and(eq(workingHours.staffId, id!), eq(workingHours.businessId, business.id)));
  if (input.hours.length) await db.insert(workingHours).values(input.hours.map((h) => ({ businessId: business.id, staffId: id!, weekday: h.weekday, startTime: h.start, endTime: h.end })));
  revalidatePath("/ajustes");
  revalidatePath("/agenda");
  return { ok: true, message: "Profesional guardado." };
}

export async function saveWhatsApp(input: { displayPhone: string; phoneNumberId: string; wabaId: string; accessToken: string }): Promise<ActionResult> {
  const { business } = await requireUser({ allowNotOnboarded: true });
  const pnid = input.phoneNumberId.trim() || null;
  if (pnid) {
    const [other] = await db.select({ id: businesses.id }).from(businesses).where(eq(businesses.waPhoneNumberId, pnid));
    if (other && other.id !== business.id) return { ok: false, error: "Ese Phone Number ID ya está conectado a otro negocio." };
  }
  await db.update(businesses).set({
    waDisplayPhone: input.displayPhone.trim(), waPhoneNumberId: pnid, waWabaId: input.wabaId.trim() || null,
    // El token solo se cambia si se escribe uno nuevo.
    ...(input.accessToken.trim() ? { waAccessToken: input.accessToken.trim() } : {}),
  }).where(eq(businesses.id, business.id));
  revalidatePath("/ajustes");
  return { ok: true, message: "Conexión de WhatsApp guardada." };
}

export async function retryFreedSlot(appointmentId: number): Promise<ActionResult> {
  const { business } = await requireUser();
  const a = await ownAppt(business.id, appointmentId);
  await onSlotFreed(business, a);
  return { ok: true };
}

export async function bulkIds(ids: number[]) {
  const { business } = await requireUser();
  return db.select().from(appointments).where(and(eq(appointments.businessId, business.id), inArray(appointments.id, ids)));
}

export async function moveAppointmentLocal(id: number, staffId: number, date: string, time: string, notify = true): Promise<ActionResult> {
  const { business } = await requireUser();
  return moveAppointment(id, staffId, atLocal(date, time, business.timezone).toISOString(), notify);
}

export async function sendTemplatesToMeta(): Promise<ActionResult> {
  const { business } = await requireUser();
  const { submitTemplates } = await import("@/lib/whatsapp/meta-admin");
  const res = await submitTemplates(business);
  const bad = res.filter((r) => !r.ok);
  revalidatePath("/ajustes");
  return bad.length
    ? { ok: false, error: bad.map((r) => `${r.name}: ${r.error}`).join(" · ") }
    : { ok: true, message: "Plantillas enviadas a Meta. La revisión suele tardar de minutos a 24 h." };
}

export async function testMetaConnection(): Promise<ActionResult> {
  const { business } = await requireUser();
  const { checkConnection } = await import("@/lib/whatsapp/meta-admin");
  const r = await checkConnection(business);
  return r.ok ? { ok: true, message: `Conectado: ${r.info?.verified_name ?? ""} ${r.info?.display_phone_number ?? ""} (calidad ${r.info?.quality_rating ?? "?"})` } : { ok: false, error: r.error };
}
