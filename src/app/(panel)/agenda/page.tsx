import Link from "next/link";
import { and, eq, gt, inArray, isNull, lt, or } from "drizzle-orm";
import { DateTime } from "luxon";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { timeOff, workingHours } from "@/lib/db/schema";
import { activeServices, activeStaff } from "@/lib/business";
import { displayStatus } from "@/lib/appointments";
import { dayAppointments } from "@/lib/queries/day";
import { addDaysIso, isoDate, local, minutesOfDay, now, startOfLocalDay, weekdayOf, longDayLabel } from "@/lib/time";
import { AgendaBoard, type Block } from "./board";
import { NewAppointmentButton } from "@/components/NewAppointment";
import { BlockTimeButton } from "./block-time";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

export default async function AgendaPage({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const { business: b } = await requireUser();
  const sp = await searchParams;
  const t = now();
  const today = isoDate(t, b.timezone);
  const date = sp.d && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? sp.d : today;
  const monday = DateTime.fromISO(date).startOf("week").toISODate()!;
  const week = Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
  const [team, svcs, rows] = await Promise.all([activeStaff(b.id), activeServices(b.id), dayAppointments(b, date)]);
  const ids = team.map((s) => s.id);
  const wd = weekdayOf(date);
  const dayStart = startOfLocalDay(date, b.timezone);
  const dayEnd = startOfLocalDay(addDaysIso(date, 1), b.timezone);
  const [hours, offs] = ids.length ? await Promise.all([
    db.select().from(workingHours).where(and(inArray(workingHours.staffId, ids), eq(workingHours.weekday, wd))),
    db.select().from(timeOff).where(and(eq(timeOff.businessId, b.id), or(isNull(timeOff.staffId), inArray(timeOff.staffId, ids)), lt(timeOff.startAt, dayEnd), gt(timeOff.endAt, dayStart))),
  ]) : [[], []];

  const mins = (d: Date) => { const l = local(d, b.timezone); return Math.max(0, Math.min(24 * 60, Math.round(l.diff(DateTime.fromISO(date, { zone: b.timezone }).startOf("day"), "minutes").minutes))); };
  let from = 9 * 60, to = 20 * 60;
  if (hours.length) { from = Math.min(...hours.map((h) => minutesOfDay(h.startTime))); to = Math.max(...hours.map((h) => minutesOfDay(h.endTime))); }
  for (const r of rows) if (r.appt.status !== "cancelled") { from = Math.min(from, mins(r.appt.startAt)); to = Math.max(to, mins(r.appt.endAt)); }
  from = Math.floor(from / 60) * 60; to = Math.ceil(to / 60) * 60;

  const blocks: Block[] = [];
  for (const r of rows) {
    if (r.appt.status === "cancelled") continue;
    const st = displayStatus(b, r.appt, t);
    blocks.push({
      kind: "appt", id: r.appt.id, staffId: r.staff.id, start: mins(r.appt.startAt), end: mins(r.appt.endAt),
      title: r.customer.name || r.customer.phone, sub: r.service.name, status: st, customerId: r.customer.id, serviceId: r.service.id,
      movable: ["pending", "confirmed", "risk"].includes(st) && r.appt.startAt > t,
    });
  }
  for (const o of offs) {
    for (const s of team) {
      if (o.staffId !== null && o.staffId !== s.id) continue;
      blocks.push({ kind: "off", id: o.id, staffId: s.id, start: mins(o.startAt < dayStart ? dayStart : o.startAt), end: o.endAt > dayEnd ? 24 * 60 : mins(o.endAt), title: o.reason || "Bloqueado", sub: o.staffId === null ? "Todo el negocio" : "" });
    }
  }
  const working = team.map((s) => ({ staffId: s.id, ranges: hours.filter((h) => h.staffId === s.id).map((h) => [minutesOfDay(h.startTime), minutesOfDay(h.endTime)] as [number, number]) }));
  const nowMin = date === today ? mins(t) : null;
  const title = longDayLabel(date, b.timezone);

  return (
    <>
      <AutoRefresh seconds={20} />
      <div className="page-head">
        <div><h1>Agenda</h1><p>{title.charAt(0).toUpperCase() + title.slice(1)}</p></div>
        <div className="row">
          <BlockTimeButton staff={team.map((s) => ({ id: s.id, name: s.name }))} defaultDate={date} />
          <NewAppointmentButton services={svcs} staff={team} defaultDate={date} />
        </div>
      </div>
      <nav className="weekstrip" aria-label="Semana">
        <Link href={`/agenda?d=${addDaysIso(monday, -7)}`} aria-label="Semana anterior">‹</Link>
        {week.map((d) => {
          const l = DateTime.fromISO(d).setLocale("es");
          return (
            <Link key={d} href={`/agenda?d=${d}`} aria-current={d === date ? "date" : undefined} className={d === today ? "today" : ""}>
              <span className="wd">{l.toFormat("ccc").replace(".", "")}</span><span className="dn">{l.day}</span>
            </Link>
          );
        })}
        <Link href={`/agenda?d=${addDaysIso(monday, 7)}`} aria-label="Semana siguiente">›</Link>
      </nav>
      {team.length ? (
        <AgendaBoard date={date} from={from} to={to} staff={team.map((s) => ({ id: s.id, name: s.name, color: s.color }))} working={working} blocks={blocks} nowMin={nowMin} services={svcs.map((s) => ({ id: s.id, durationMin: s.durationMin }))} />
      ) : <div className="card empty">Añade a tu equipo en Ajustes para ver la agenda.</div>}
      <div className="legend">
        <span><i style={{ background: "var(--brand)" }} />Confirmada</span>
        <span><i style={{ background: "#f6c9b8" }} />Sin confirmar</span>
        <span><i style={{ background: "var(--risk)" }} />Riesgo</span>
        <span><i style={{ background: "#e3e7e4" }} />Atendida</span>
        <span><i style={{ background: "#3f4a48" }} />No vino</span>
        <span><i style={{ background: "#d9dedb" }} />Bloqueado</span>
      </div>
      <p className="small muted">Arrastra una cita para moverla (en el móvil, tócala). Al moverla avisamos al cliente por WhatsApp.</p>
    </>
  );
}
