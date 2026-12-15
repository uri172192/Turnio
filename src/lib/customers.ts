import { and, eq } from "drizzle-orm";
import { db, type DbOrTx } from "./db";
import { customers, conversations } from "./db/schema";

/** Normaliza un teléfono a E.164 sin '+'. Los números de 9 cifras se asumen de España. */
export function normalizePhone(raw: string, defaultCc = "34") {
  let d = (raw || "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.length === 9) d = defaultCc + d;
  return d.replace(/\D/g, "");
}

export function prettyPhone(e164: string) {
  const d = e164.replace(/\D/g, "");
  if (d.startsWith("34") && d.length === 11) return `+34 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}`;
  return "+" + d;
}

export async function upsertCustomer(businessId: number, phone: string, name?: string, q: DbOrTx = db) {
  const p = normalizePhone(phone);
  const [existing] = await q.select().from(customers).where(and(eq(customers.businessId, businessId), eq(customers.phone, p)));
  if (existing) {
    if (name && !existing.name) {
      const [u] = await q.update(customers).set({ name }).where(eq(customers.id, existing.id)).returning();
      return u;
    }
    return existing;
  }
  const [c] = await q
    .insert(customers)
    .values({ businessId, phone: p, name: name ?? "" })
    .onConflictDoUpdate({ target: [customers.businessId, customers.phone], set: { phone: p } })
    .returning();
  return c;
}

export async function getConversation(businessId: number, customerId: number, q: DbOrTx = db) {
  const [c] = await q.select().from(conversations).where(and(eq(conversations.businessId, businessId), eq(conversations.customerId, customerId)));
  if (c) return c;
  const [n] = await q
    .insert(conversations)
    .values({ businessId, customerId })
    .onConflictDoUpdate({ target: [conversations.businessId, conversations.customerId], set: { lastActivityAt: new Date() } })
    .returning();
  return n;
}

export function firstName(name: string) {
  return (name || "").trim().split(/\s+/)[0] || "";
}
