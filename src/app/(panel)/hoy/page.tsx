import { and, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { activeServices, activeStaff } from "@/lib/business";
import { displayStatus } from "@/lib/appointments";
import { freeGaps } from "@/lib/availability";
import { dayAppointments, dayFreedSlots } from "@/lib/queries/day";
import { hhmm, isoDate, longDayLabel, now } from "@/lib/time";
import { ApptActions } from "@/components/ApptActions";
import { NewAppointmentButton } from "@/components/NewAppointment";
import { AutoRefresh } from "@/components/AutoRefresh";
import { db } from "@/lib/db";
import { STATUS_LABEL } from "@/lib/labels";
import { activityLog } from "@/lib/db/schema";
import { desc } from "drizzle-orm";

export const dynamic = "force-dynamic";


export default async function HoyPage() {
  const { business: b } = await requireUser();
  const t = now();
  const today = isoDate(t, b.timezone);
  const [rows, freed, svcs, team, recent] = await Promise.all([
    dayAppointments(b, today), dayFreedSlots(b, today), activeServices(b.id), activeStaff(b.id),
    db.select().from(activityLog).where(and(eq(activityLog.businessId, b.id))).orderBy(desc(activityLog.createdAt)).limit(6),
  ]);
  const minDur = Math.min(...svcs.map((s) => s.durationMin), 30);
  const gaps = await freeGaps(b, team, today, t, minDur);
  const active = rows.filter((r) => r.appt.status !== "cancelled");
  const unconfirmed = active.filter((r) => r.appt.status === "pending" && r.appt.startAt > t).length;

  type Item = { at: Date; key: string; node: React.ReactNode };
  const items: Item[] = [];
  for (const r of rows) {
    if (r.appt.status === "cancelled") continue;
    const st = displayStatus(b, r.appt, t);
    items.push({
      at: r.appt.startAt, key: "a" + r.appt.id,
      node: (
        <div className={`tl-item ${st === "risk" ? "risk" : ""}`}>
          <div className="time">{hhmm(r.appt.startAt, b.timezone)}</div>
          <div>
            <div className="row" style={{ gap: 8 }}><span className="who">{r.customer.name || r.customer.phone}</span><span className={`pill st-${st}`}>{STATUS_LABEL[st]}</span>
              {r.customer.noShowCount >= 2 ? <span className="pill st-pending" title="No-shows acumulados">⚠ {r.customer.noShowCount} no-shows</span> : null}
              {r.appt.source === "waitlist" ? <span className="pill st-free">Lista de espera</span> : null}
            </div>
            <div className="small muted">{r.service.name} · {r.staff.name} · {r.service.durationMin} min</div>
          </div>
          <ApptActions id={r.appt.id} customerId={r.customer.id} status={st} started={r.appt.startAt <= t} />
        </div>
      ),
    });
  }
  for (const f of freed) {
    items.push({
      at: f.slot.startAt, key: "f" + f.slot.id,
      node: (
        <div className="tl-item free">
          <div className="time">{hhmm(f.slot.startAt, b.timezone)}</div>
          <div>
            <div className="row" style={{ gap: 8 }}><span className="who">Hueco liberado</span><span className="pill st-free">Ofreciéndose</span></div>
            <div className="small muted">{f.staff.name} · {f.offer ? `Ofrecido a ${f.offer.c.name || f.offer.c.phone}, caduca a las ${hhmm(f.offer.e.offerExpiresAt!, b.timezone)}` : "Buscando en la lista de espera"}</div>
          </div>
          <div />
        </div>
      ),
    });
  }
  items.sort((a, c) => a.at.getTime() - c.at.getTime());
  const dayTitle = longDayLabel(today, b.timezone);

  return (
    <>
      <AutoRefresh seconds={15} />
      <div className="page-head">
        <div><h1>Hoy</h1><p>{dayTitle.charAt(0).toUpperCase() + dayTitle.slice(1)} · {active.length} citas</p></div>
        <NewAppointmentButton services={svcs} staff={team} defaultDate={today} />
      </div>
      <div className="grid cols-3">
        <div className="stat hl"><div className="n">{active.length}</div><div className="l">citas hoy</div></div>
        <div className="stat"><div className="n">{unconfirmed}</div><div className="l">sin confirmar</div></div>
        <div className="stat"><div className="n">{gaps.length}</div><div className="l">{gaps.length === 1 ? "hueco libre" : "huecos libres"}</div></div>
      </div>
      <div className="section-title"><h2>Citas del día</h2></div>
      {items.length ? <div className="timeline">{items.map((i) => <div key={i.key}>{i.node}</div>)}</div> : <div className="card empty">No hay citas hoy. Comparte tu enlace de WhatsApp para recibir reservas.</div>}
      {gaps.length ? (
        <>
          <div className="section-title"><h2>Huecos libres que quedan</h2></div>
          <div className="row">{gaps.map((g, i) => <span key={i} className="pill st-free">{hhmm(g.start, b.timezone)}–{hhmm(g.end, b.timezone)} · {team.find((s) => s.id === g.staffId)?.name}</span>)}</div>
        </>
      ) : null}
      {recent.length ? (
        <>
          <div className="section-title"><h2>Últimos movimientos</h2></div>
          <div className="card"><ul className="lines">{recent.map((l) => <li key={l.id}><span className="t">{hhmm(l.createdAt, b.timezone)}</span><span>{l.text}</span></li>)}</ul></div>
        </>
      ) : null}
    </>
  );
}
