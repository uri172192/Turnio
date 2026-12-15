import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { appointments, customers, services, staff } from "@/lib/db/schema";
import { prettyPhone } from "@/lib/customers";
import { settingsOf } from "@/lib/business";
import { displayStatus } from "@/lib/appointments";
import { euros, hhmm, isoDate } from "@/lib/time";
import { SOURCE_LABEL, STATUS_LABEL } from "@/lib/labels";
import { CustomerForm } from "./form";

export const dynamic = "force-dynamic";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { business: b } = await requireUser();
  const [c] = await db.select().from(customers).where(and(eq(customers.id, Number((await params).id)), eq(customers.businessId, b.id)));
  if (!c) notFound();
  const hist = await db.select({ a: appointments, s: services, st: staff }).from(appointments)
    .innerJoin(services, eq(services.id, appointments.serviceId)).innerJoin(staff, eq(staff.id, appointments.staffId))
    .where(eq(appointments.customerId, c.id)).orderBy(desc(appointments.startAt)).limit(100);
  const attended = hist.filter((h) => h.a.status === "attended");
  const spent = attended.reduce((s, h) => s + h.a.priceCents, 0);
  const flagged = c.noShowCount >= settingsOf(b).noShowFlagThreshold;
  return (
    <>
      <div className="page-head">
        <div><h1>{c.name || "Sin nombre"}</h1><p><a href={`tel:+${c.phone}`}>{prettyPhone(c.phone)}</a> · <Link href={`/conversaciones/${c.id}`}>Abrir chat</Link></p></div>
        <Link className="btn ghost" href="/clientes">‹ Clientes</Link>
      </div>
      {flagged ? <div className="flash err">Este cliente ha faltado {c.noShowCount} veces sin avisar. Puedes bloquear su reserva por WhatsApp abajo.</div> : null}
      <div className="grid cols-4">
        <div className="stat"><div className="n">{hist.length}</div><div className="l">citas</div></div>
        <div className="stat"><div className="n">{attended.length}</div><div className="l">atendidas</div></div>
        <div className="stat"><div className="n">{c.noShowCount}</div><div className="l">no-shows</div></div>
        <div className="stat"><div className="n">{euros(spent)}</div><div className="l">facturado</div></div>
      </div>
      <div className="section-title"><h2>Ficha</h2></div>
      <CustomerForm id={c.id} name={c.name} notes={c.notes} blocked={c.blocked} consent={c.consentAt ? isoDate(c.consentAt, b.timezone).split("-").reverse().join("/") : null} />
      <div className="section-title"><h2>Historial</h2></div>
      <div className="scrollx">
        <table className="list">
          <thead><tr><th>Fecha</th><th>Servicio</th><th>Profesional</th><th>Estado</th><th>Origen</th></tr></thead>
          <tbody>
            {hist.map(({ a, s, st }) => {
              const ds = displayStatus(b, a);
              return (
                <tr key={a.id}>
                  <td>{isoDate(a.startAt, b.timezone).split("-").reverse().join("/")} {hhmm(a.startAt, b.timezone)}</td>
                  <td>{s.name}</td><td>{st.name}</td>
                  <td><span className={`pill st-${ds}`}>{STATUS_LABEL[ds]}</span></td>
                  <td className="small muted">{SOURCE_LABEL[a.source]}</td>
                </tr>
              );
            })}
            {!hist.length ? <tr><td colSpan={5} className="empty">Sin citas.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
