"use server";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { businesses, services, staff, workingHours } from "@/lib/db/schema";
import { SECTORS, STAFF_COLORS, type SectorKey } from "@/lib/sectors";

export type OnboardingInput = {
  business: { name: string; sector: SectorKey; address: string; contactPhone: string };
  services: { name: string; durationMin: number; price: number }[];
  team: { name: string }[];
  hours: { weekday: number; start: string; end: string }[];
  whatsapp: { displayPhone: string; phoneNumberId: string; wabaId: string; accessToken: string };
};

export async function completeOnboarding(input: OnboardingInput): Promise<{ error?: string }> {
  const { business: b } = await requireUser({ allowNotOnboarded: true });
  if (!input.business.name.trim()) return { error: "Pon el nombre del negocio." };
  const svcs = input.services.filter((s) => s.name.trim() && s.durationMin > 0);
  if (!svcs.length) return { error: "Añade al menos un servicio." };
  const team = input.team.filter((t) => t.name.trim());
  if (!team.length) return { error: "Añade al menos un profesional." };
  if (team.length > 5) return { error: "El plan Equipo admite hasta 5 profesionales." };
  if (!input.hours.length) return { error: "Indica al menos un día de apertura." };
  for (const h of input.hours) if (h.end <= h.start) return { error: "Revisa el horario: la hora de cierre debe ser posterior a la de apertura." };
  if (input.whatsapp.phoneNumberId.trim()) {
    const [other] = await db.select({ id: businesses.id }).from(businesses).where(eq(businesses.waPhoneNumberId, input.whatsapp.phoneNumberId.trim()));
    if (other && other.id !== b.id) return { error: "Ese Phone Number ID ya está conectado a otro negocio." };
  }

  await db.transaction(async (tx) => {
    await tx.update(businesses).set({
      name: input.business.name.trim(), sector: input.business.sector in SECTORS ? input.business.sector : "otro",
      address: input.business.address.trim(), contactPhone: input.business.contactPhone.trim(),
      waDisplayPhone: input.whatsapp.displayPhone.trim(), waPhoneNumberId: input.whatsapp.phoneNumberId.trim() || null,
      waWabaId: input.whatsapp.wabaId.trim() || null, ...(input.whatsapp.accessToken.trim() ? { waAccessToken: input.whatsapp.accessToken.trim() } : {}),
      plan: b.plan === "trial" && team.length === 1 ? "trial" : b.plan, onboarded: true,
    }).where(eq(businesses.id, b.id));
    // Si se repite el alta, se rehacen servicios y equipo.
    await tx.delete(workingHours).where(eq(workingHours.businessId, b.id));
    await tx.update(staff).set({ active: false }).where(eq(staff.businessId, b.id));
    await tx.update(services).set({ active: false }).where(eq(services.businessId, b.id));
    await tx.insert(services).values(svcs.map((s, i) => ({ businessId: b.id, name: s.name.trim(), durationMin: Math.round(s.durationMin), priceCents: Math.round((s.price || 0) * 100), sort: i })));
    const created = await tx.insert(staff).values(team.map((t, i) => ({ businessId: b.id, name: t.name.trim(), color: STAFF_COLORS[i % STAFF_COLORS.length], sort: i }))).returning();
    await tx.insert(workingHours).values(created.flatMap((s) => input.hours.map((h) => ({ businessId: b.id, staffId: s.id, weekday: h.weekday, startTime: h.start, endTime: h.end }))));
  });
  redirect("/alta/listo");
}
