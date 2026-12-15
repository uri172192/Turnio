import { and, eq, sql } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { conversations } from "@/lib/db/schema";
import { BottomNav, SideNav } from "@/components/Nav";
import { modeFor } from "@/lib/whatsapp/client";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const { business } = await requireUser();
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(conversations).where(and(eq(conversations.businessId, business.id), eq(conversations.needsHuman, true)));
  const badges = { chats: r?.n ?? 0 };
  const simulated = modeFor(business) === "simulated";
  return (
    <div className="shell">
      <SideNav businessName={business.name} badges={badges} />
      <div>
        <header className="topbar"><span className="logo">Turnio</span><span className="biz">{business.name}</span></header>
        <main className="main">
          {simulated ? (
            <div className="flash ok small noprint">Modo simulado: los mensajes de WhatsApp no salen de Turnio. Pruébalo en el <a href="/simulador">Simulador</a> o conecta tu número en <a href="/ajustes#whatsapp">Ajustes</a>.</div>
          ) : null}
          {children}
        </main>
      </div>
      <BottomNav badges={badges} />
    </div>
  );
}
