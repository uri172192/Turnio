import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { activityLog, customers, freedSlots, services, staff, waitlistEntries } from "@/lib/db/schema";
import { hhmm, isoDate, now, shortDayLabel, startOfLocalDay, whenPhrase } from "@/lib/time";
import { POD_LABEL } from "@/lib/labels";
import { AutoRefresh } from "@/components/AutoRefresh";
import { EntryActions } from "./entry-actions";

export const dynamic = "force-dynamic";

export default async function WaitlistPage() {
  const { business: b } = await requireUser();
  const t = now();
  const today = isoDate(t, b.timezone);
  const rows = await db
    .select({ e: waitlistEntries, c: customers, s: services, st: staff })
    .from(waitlistEntries)
    .innerJoin(customers, eq(customers.id, waitlistEntries.customerId))
    .innerJoin(services, eq(services.id, waitlistEntries.serviceId))
    .leftJoin(staff, eq(staff.id, waitlistEntries.staffId))
    .where(and(eq(waitlistEntries.businessId, b.id), inArray(waitlistEntries.status, ["waiting", "offered"]), gte(waitlistEntries.date, today)))
    .orderBy(asc(waitlistEntries.date), asc(waitlistEntries.createdAt));
  const offered = rows.filter((r) => r.e.status === "offered");
  const slotIds = offered.map((r) => r.e.offerSlotId!).filter(Boolean);
  const slots = slotIds.length ? await db.select({ f: freedSlots, st: staff }).from(freedSlots).innerJoin(staff, eq(staff.id, freedSlots.staffId)).where(inArray(freedSlots.id, slotIds)) : [];
  const log = await db.select().from(activityLog)
    .where(and(eq(activityLog.businessId, b.id), gte(activityLog.createdAt, startOfLocalDay(today, b.timezone)), inArray(activityLog.kind, ["cancelled", "offer_sent", "offer_expired", "slot_recovered", "slot_released", "waitlist_join"])))
    .orderBy(desc(activityLog.createdAt)).limit(30);

  return (
    <>
      <AutoRefresh seconds={10} />
      <div className="page-head"><div><h1>Lista de espera</h1><p>{rows.length} {rows.length === 1 ? "persona esperando" : "personas esperando"} · {offered.length} {offered.length === 1 ? "oferta activa" : "ofertas activas"}</p></div></div>

      {offered.map((r) => {
        const sl = slots.find((x) => x.f.id === r.e.offerSlotId);
        const left = r.e.offerExpiresAt ? Math.max(0, Math.round((r.e.offerExpiresAt.getTime() - t.getTime()) / 60000)) : 0;
        return (
          <div key={r.e.id} className="card" style={{ background: "var(--brand)", color: "#fff", borderColor: "var(--brand)", marginBottom: 14 }}>
            <div className="small" style={{ opacity: .85 }}>Oferta activa</div>
            <h2 style={{ margin: "4px 0" }}>{sl ? `${whenPhrase(sl.f.startAt, b.timezone)} · ${r.s.name} con ${sl.st.name}` : r.s.name}</h2>
            <div className="small">Enviada a {r.c.name || r.c.phone} · caduca en {left} min</div>
          </div>
        );
      })}

      <div className="section-title"><h2>Esperando hueco</h2></div>
      {rows.length ? (
        <div className="card" style={{ padding: "4px 16px" }}>
          <ul className="lines">
            {rows.map((r, i) => (
              <li key={r.e.id}>
                <span className="pos">{i + 1}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{r.c.name || r.c.phone}</div>
                  <div className="small muted">{r.e.date === today ? "Hoy" : shortDayLabel(r.e.date)} · {r.s.name}{r.st ? ` con ${r.st.name}` : ""} · {POD_LABEL[r.e.partOfDay]}</div>
                </div>
                {r.e.status === "offered" ? <span className="pill st-confirmed">Ofertado</span> : <EntryActions id={r.e.id} />}
              </li>
            ))}
          </ul>
        </div>
      ) : <div className="card empty">Nadie en la lista de espera. Los clientes se apuntan desde WhatsApp cuando no encuentran hora.</div>}

      <div className="section-title"><h2>Registro de hoy</h2></div>
      <div className="card" style={{ padding: "4px 16px" }}>
        {log.length ? <ul className="lines">{log.map((l) => <li key={l.id}><span className="t">{hhmm(l.createdAt, b.timezone)}</span><span>{l.text}</span></li>)}</ul> : <p className="muted">Sin movimientos hoy.</p>}
      </div>
    </>
  );
}
