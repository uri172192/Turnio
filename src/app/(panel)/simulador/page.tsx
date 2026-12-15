import { desc, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { customers } from "@/lib/db/schema";
import { Simulator } from "./simulator";

export const dynamic = "force-dynamic";

export default async function SimulatorPage() {
  const { business: b } = await requireUser();
  const recent = await db.select({ name: customers.name, phone: customers.phone }).from(customers).where(eq(customers.businessId, b.id)).orderBy(desc(customers.createdAt)).limit(8);
  return (
    <>
      <div className="page-head"><div><h1>Simulador de WhatsApp</h1><p>Prueba el bot como si fueras un cliente. Usa el mismo motor que el WhatsApp real.</p></div></div>
      <Simulator businessName={b.name} recent={recent.filter((r) => !r.phone.startsWith("borrado"))} />
    </>
  );
}
