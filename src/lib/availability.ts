/**
 * Cálculo único de huecos libres. Lo usan el bot y el panel para que nunca
 * den respuestas distintas: horario del profesional − citas − bloqueos − márgenes.
 */
import { and, eq, gt, inArray, isNull, lt, ne, or } from "drizzle-orm";
import { db, type DbOrTx } from "./db";
import { appointments, freedSlots, services, timeOff, workingHours, type Business, type Service, type Staff } from "./db/schema";
import { settingsOf, staffDoesService } from "./business";
import { addDaysIso, atLocal, now as clock, startOfLocalDay, weekdayOf } from "./time";

export type Slot = { start: Date; end: Date; staffIds: number[] };

type Interval = { s: number; e: number };

export type SlotOptions = {
  /** Ignorar la antelación mínima (citas creadas por el negocio). */
  ignoreNotice?: boolean;
  /** Cita que se está moviendo: no cuenta como ocupada. */
  excludeAppointmentId?: number;
  /** Mostrar también huecos reservados temporalmente para la lista de espera. */
  includeHeldSlots?: boolean;
  /** Hueco de lista de espera que se está aceptando: no cuenta como reservado. */
  allowHeldSlotId?: number;
  now?: Date;
};

const MIN = 60_000;

export async function daySlots(
  business: Business,
  service: Service,
  staffList: Staff[],
  dateIso: string,
  opts: SlotOptions = {},
  q: DbOrTx = db,
): Promise<Slot[]> {
  const st = settingsOf(business);
  const tz = business.timezone;
  const nowD = opts.now ?? clock();
  const candidates = staffList.filter((s) => s.active && staffDoesService(s, service.id));
  if (!candidates.length) return [];
  const ids = candidates.map((s) => s.id);
  const dayStart = startOfLocalDay(dateIso, tz);
  const dayEnd = startOfLocalDay(addDaysIso(dateIso, 1), tz);
  const wd = weekdayOf(dateIso);

  const [hours, offs, appts, held] = await Promise.all([
    q.select().from(workingHours).where(and(inArray(workingHours.staffId, ids), eq(workingHours.weekday, wd))),
    q.select().from(timeOff).where(and(
      eq(timeOff.businessId, business.id),
      or(isNull(timeOff.staffId), inArray(timeOff.staffId, ids)),
      lt(timeOff.startAt, dayEnd), gt(timeOff.endAt, dayStart),
    )),
    q.select({ id: appointments.id, staffId: appointments.staffId, startAt: appointments.startAt, endAt: appointments.endAt, buffer: services.bufferMin })
      .from(appointments).innerJoin(services, eq(services.id, appointments.serviceId))
      .where(and(
        inArray(appointments.staffId, ids),
        inArray(appointments.status, ["pending", "confirmed"]),
        lt(appointments.startAt, dayEnd), gt(appointments.endAt, new Date(dayStart.getTime() - 4 * 60 * MIN)),
        opts.excludeAppointmentId ? ne(appointments.id, opts.excludeAppointmentId) : undefined,
      )),
    opts.includeHeldSlots ? Promise.resolve([]) : q.select().from(freedSlots).where(and(
      inArray(freedSlots.staffId, ids), eq(freedSlots.status, "offering"),
      lt(freedSlots.startAt, dayEnd), gt(freedSlots.endAt, dayStart),
    )),
  ]);

  const step = Math.max(5, st.slotStepMinutes) * MIN;
  const need = service.durationMin * MIN;
  const needWithBuffer = (service.durationMin + service.bufferMin) * MIN;
  const earliest = opts.ignoreNotice ? -Infinity : nowD.getTime() + st.minNoticeMinutes * MIN;
  const byStart = new Map<number, number[]>();

  for (const s of candidates) {
    const busy: Interval[] = [
      ...offs.filter((o) => o.staffId === null || o.staffId === s.id).map((o) => ({ s: o.startAt.getTime(), e: o.endAt.getTime() })),
      ...appts.filter((a) => a.staffId === s.id).map((a) => ({ s: a.startAt.getTime(), e: a.endAt.getTime() + a.buffer * MIN })),
      ...held.filter((h) => h.staffId === s.id && h.id !== opts.allowHeldSlotId).map((h) => ({ s: h.startAt.getTime(), e: h.endAt.getTime() })),
    ];
    for (const wh of hours.filter((h) => h.staffId === s.id)) {
      const ws = atLocal(dateIso, wh.startTime.slice(0, 5), tz).getTime();
      const we = atLocal(dateIso, wh.endTime.slice(0, 5), tz).getTime();
      for (let t = ws; t + need <= we; t += step) {
        if (t < earliest) continue;
        const e = t + needWithBuffer;
        // El margen puede pasarse del cierre, la cita no.
        if (busy.some((b) => t < b.e && e > b.s)) continue;
        const list = byStart.get(t) ?? [];
        list.push(s.id);
        byStart.set(t, list);
      }
    }
  }
  return [...byStart.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, staffIds]) => ({ start: new Date(t), end: new Date(t + need), staffIds }));
}

/** ¿Está libre esta hora exacta para este profesional? Usa la misma función. */
export async function isSlotFree(
  business: Business, service: Service, staffMember: Staff, start: Date, dateIso: string, opts: SlotOptions = {}, q: DbOrTx = db,
) {
  const slots = await daySlots(business, service, [staffMember], dateIso, opts, q);
  return slots.some((s) => s.start.getTime() === start.getTime());
}

/** Días (desde fromIso) que tienen al menos un hueco. */
export async function daysWithSlots(
  business: Business, service: Service, staffList: Staff[], fromIso: string, count: number, opts: SlotOptions = {},
) {
  const out: { date: string; slots: Slot[] }[] = [];
  for (let i = 0; i < count; i++) {
    const d = addDaysIso(fromIso, i);
    const slots = await daySlots(business, service, staffList, d, opts);
    if (slots.length) out.push({ date: d, slots });
  }
  return out;
}

/** Huecos libres (intervalos continuos) de cada profesional en un día, desde «from». */
export async function freeGaps(business: Business, staffList: Staff[], dateIso: string, from: Date, minMinutes: number, q: DbOrTx = db) {
  const tz = business.timezone;
  const ids = staffList.map((s) => s.id);
  if (!ids.length) return [];
  const dayStart = startOfLocalDay(dateIso, tz);
  const dayEnd = startOfLocalDay(addDaysIso(dateIso, 1), tz);
  const wd = weekdayOf(dateIso);
  const [hours, offs, appts] = await Promise.all([
    q.select().from(workingHours).where(and(inArray(workingHours.staffId, ids), eq(workingHours.weekday, wd))),
    q.select().from(timeOff).where(and(eq(timeOff.businessId, business.id), or(isNull(timeOff.staffId), inArray(timeOff.staffId, ids)), lt(timeOff.startAt, dayEnd), gt(timeOff.endAt, dayStart))),
    q.select({ staffId: appointments.staffId, startAt: appointments.startAt, endAt: appointments.endAt, buffer: services.bufferMin })
      .from(appointments).innerJoin(services, eq(services.id, appointments.serviceId))
      .where(and(inArray(appointments.staffId, ids), inArray(appointments.status, ["pending", "confirmed"]), lt(appointments.startAt, dayEnd), gt(appointments.endAt, dayStart))),
  ]);
  const out: { staffId: number; start: Date; end: Date }[] = [];
  for (const s of staffList) {
    const busy = [
      ...offs.filter((o) => o.staffId === null || o.staffId === s.id).map((o) => ({ s: o.startAt.getTime(), e: o.endAt.getTime() })),
      ...appts.filter((a) => a.staffId === s.id).map((a) => ({ s: a.startAt.getTime(), e: a.endAt.getTime() + a.buffer * MIN })),
    ].sort((a, b) => a.s - b.s);
    for (const wh of hours.filter((h) => h.staffId === s.id).sort((a, b) => a.startTime.localeCompare(b.startTime))) {
      let cur = Math.max(atLocal(dateIso, wh.startTime.slice(0, 5), tz).getTime(), from.getTime());
      const we = atLocal(dateIso, wh.endTime.slice(0, 5), tz).getTime();
      for (const b of busy) {
        if (b.e <= cur || b.s >= we) continue;
        if (b.s - cur >= minMinutes * MIN) out.push({ staffId: s.id, start: new Date(cur), end: new Date(b.s) });
        cur = Math.max(cur, b.e);
      }
      if (we - cur >= minMinutes * MIN) out.push({ staffId: s.id, start: new Date(cur), end: new Date(we) });
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}
