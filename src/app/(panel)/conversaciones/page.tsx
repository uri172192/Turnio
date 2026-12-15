import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { conversations, customers, messages } from "@/lib/db/schema";
import { prettyPhone } from "@/lib/customers";
import { hhmm, isoDate, now } from "@/lib/time";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

export default async function ConversationsPage() {
  const { business: b } = await requireUser();
  const rows = await db
    .select({
      conv: conversations, c: customers,
      last: sql<string>`(SELECT body FROM ${messages} m WHERE m.business_id = ${b.id} AND m.phone = ${customers.phone} ORDER BY m.id DESC LIMIT 1)`,
    })
    .from(conversations).innerJoin(customers, eq(customers.id, conversations.customerId))
    .where(eq(conversations.businessId, b.id))
    .orderBy(desc(conversations.needsHuman), desc(conversations.lastActivityAt)).limit(100);
  const t = now();
  const pending = rows.filter((r) => r.conv.needsHuman);
  return (
    <>
      <AutoRefresh seconds={10} />
      <div className="page-head"><div><h1>Conversaciones</h1><p>{pending.length ? `${pending.length} ${pending.length === 1 ? "persona quiere" : "personas quieren"} hablar contigo` : "El bot está atendiendo todos los chats"}</p></div></div>
      {rows.length ? (
        <div className="card" style={{ padding: "4px 16px" }}>
          <ul className="lines">
            {rows.map(({ conv, c, last }) => (
              <li key={conv.id}>
                <div className="pos" aria-hidden="true">{(c.name || "?").charAt(0).toUpperCase()}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Link href={`/conversaciones/${c.id}`} style={{ fontWeight: 600, textDecoration: "none" }}>{c.name || prettyPhone(c.phone)}</Link>
                  {conv.needsHuman ? <span className="badge" style={{ marginLeft: 8 }}>Quiere hablar contigo</span> : conv.pausedUntil && conv.pausedUntil > t ? <span className="pill st-pending" style={{ marginLeft: 8 }}>Bot en pausa</span> : null}
                  <div className="small muted" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{last ?? ""}</div>
                </div>
                <span className="t">{isoDate(conv.lastActivityAt, b.timezone) === isoDate(t, b.timezone) ? hhmm(conv.lastActivityAt, b.timezone) : isoDate(conv.lastActivityAt, b.timezone).slice(5).split("-").reverse().join("/")}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : <div className="card empty">Aún no hay conversaciones. Cuando un cliente escriba a tu WhatsApp aparecerá aquí.</div>}
    </>
  );
}
