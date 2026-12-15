import Link from "next/link";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { appointments, customers } from "@/lib/db/schema";
import { prettyPhone } from "@/lib/customers";
import { settingsOf } from "@/lib/business";
import { isoDate } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { business: b } = await requireUser();
  const q = ((await searchParams).q ?? "").trim();
  const digits = q.replace(/\D/g, "");
  const rows = await db
    .select({
      c: customers,
      total: sql<number>`count(${appointments.id})::int`,
      last: sql<Date | null>`max(${appointments.startAt}) FILTER (WHERE ${appointments.status} = 'attended')`,
    })
    .from(customers)
    .leftJoin(appointments, eq(appointments.customerId, customers.id))
    .where(and(eq(customers.businessId, b.id), q ? or(ilike(customers.name, `%${q}%`), digits ? ilike(customers.phone, `%${digits}%`) : undefined) : undefined))
    .groupBy(customers.id)
    .orderBy(desc(customers.createdAt))
    .limit(200);
  const thr = settingsOf(b).noShowFlagThreshold;
  return (
    <>
      <div className="page-head"><div><h1>Clientes</h1><p>{rows.length} {q ? "resultados" : "clientes"}</p></div></div>
      <form className="row" style={{ marginBottom: 14 }} role="search">
        <label htmlFor="q" style={{ position: "absolute", left: -9999 }}>Buscar</label>
        <input id="q" type="search" name="q" defaultValue={q} placeholder="Buscar por nombre o teléfono" style={{ maxWidth: 360 }} />
        <button className="btn">Buscar</button>
      </form>
      <div className="scrollx">
        <table className="list">
          <thead><tr><th>Nombre</th><th>Teléfono</th><th>Citas</th><th>No-shows</th><th>Última visita</th><th /></tr></thead>
          <tbody>
            {rows.map(({ c, total, last }) => (
              <tr key={c.id}>
                <td><Link href={`/clientes/${c.id}`} style={{ fontWeight: 600 }}>{c.name || "Sin nombre"}</Link></td>
                <td>{prettyPhone(c.phone)}</td>
                <td>{total}</td>
                <td>{c.noShowCount >= thr ? <span className="pill st-pending">⚠ {c.noShowCount}</span> : c.noShowCount}</td>
                <td>{last ? isoDate(new Date(last), b.timezone).split("-").reverse().join("/") : "—"}</td>
                <td>{c.blocked ? <span className="pill st-no_show">Reserva online bloqueada</span> : null}</td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={6} className="empty">Sin clientes todavía.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
