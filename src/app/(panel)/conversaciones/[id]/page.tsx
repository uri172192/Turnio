import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { conversations, customers } from "@/lib/db/schema";
import { prettyPhone } from "@/lib/customers";
import { chatMessages } from "@/lib/queries/chat";
import { hhmm, now } from "@/lib/time";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Bubble } from "@/components/Bubble";
import { ChatControls } from "./controls";

export const dynamic = "force-dynamic";

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { business: b } = await requireUser();
  const { id } = await params;
  const [c] = await db.select().from(customers).where(and(eq(customers.id, Number(id)), eq(customers.businessId, b.id)));
  if (!c) notFound();
  const [conv] = await db.select().from(conversations).where(eq(conversations.customerId, c.id));
  const msgs = await chatMessages(b, c.phone);
  const t = now();
  const paused = !!conv?.pausedUntil && conv.pausedUntil > t;
  const windowOpen = !!conv?.lastInboundAt && t.getTime() - conv.lastInboundAt.getTime() < 24 * 3600_000;
  return (
    <>
      <AutoRefresh seconds={6} />
      <div className="page-head">
        <div><h1>{c.name || prettyPhone(c.phone)}</h1><p><a href={`tel:+${c.phone}`}>{prettyPhone(c.phone)}</a> · <Link href={`/clientes/${c.id}`}>Ver ficha</Link></p></div>
        <Link className="btn ghost" href="/conversaciones">‹ Todas</Link>
      </div>
      <div className="flash ok small">{paused ? `Bot en pausa hasta las ${hhmm(conv!.pausedUntil!, b.timezone)}: contestas tú.` : "El bot está respondiendo en este chat. Si escribes tú, se pausa 12 h."}</div>
      <div className="chat" id="chat">
        {msgs.length ? msgs.map((m) => <Bubble key={m.id} m={m} perspective="business" />) : <div className="empty">Sin mensajes.</div>}
      </div>
      <ChatControls customerId={c.id} paused={paused} needsHuman={!!conv?.needsHuman} windowOpen={windowOpen} />
    </>
  );
}
