import { and, asc, eq } from "drizzle-orm";
import { db, type DbOrTx } from "./db";
import { businesses, defaultSettings, services, staff, activityLog, type Business, type BusinessSettings } from "./db/schema";

export function settingsOf(b: Pick<Business, "settings">): BusinessSettings {
  return { ...defaultSettings, ...(b.settings ?? {}) };
}

export async function getBusiness(id: number, q: DbOrTx = db) {
  const [b] = await q.select().from(businesses).where(eq(businesses.id, id));
  if (!b) throw new Error(`Negocio ${id} no encontrado`);
  return b;
}

export async function activeServices(businessId: number, q: DbOrTx = db) {
  return q.select().from(services).where(and(eq(services.businessId, businessId), eq(services.active, true))).orderBy(asc(services.sort), asc(services.id));
}

export async function activeStaff(businessId: number, q: DbOrTx = db) {
  return q.select().from(staff).where(and(eq(staff.businessId, businessId), eq(staff.active, true))).orderBy(asc(staff.sort), asc(staff.id));
}

export function staffDoesService(s: { serviceIds: number[] }, serviceId: number) {
  return s.serviceIds.length === 0 || s.serviceIds.includes(serviceId);
}

export async function logActivity(businessId: number, kind: string, text: string, data: Record<string, unknown> = {}, q: DbOrTx = db) {
  await q.insert(activityLog).values({ businessId, kind, text, data });
}

export const PLANS = {
  trial: { name: "Prueba gratis", priceEur: 0, maxStaff: 5, reminders: 1000 },
  solo: { name: "Solo", priceEur: 19, maxStaff: 1, reminders: 300 },
  equipo: { name: "Equipo", priceEur: 29, maxStaff: 5, reminders: 1000 },
} as const;
export type PlanKey = keyof typeof PLANS;
export function planOf(b: Pick<Business, "plan">) {
  return PLANS[(b.plan as PlanKey) in PLANS ? (b.plan as PlanKey) : "trial"];
}

/** Enlace wa.me para el número del negocio. */
export function waMeLink(b: Pick<Business, "waDisplayPhone" | "name">) {
  const digits = (b.waDisplayPhone || "").replace(/\D/g, "");
  const text = encodeURIComponent("Hola");
  return digits ? `https://wa.me/${digits}?text=${text}` : "";
}
