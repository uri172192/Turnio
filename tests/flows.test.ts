import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { DateTime } from "luxon";
import { db } from "@/lib/db";
import * as s from "@/lib/db/schema";
import { setNow } from "@/lib/time";
import { runTick } from "@/lib/jobs";
import { createAppointment, SlotTakenError, cancelAppointment } from "@/lib/appointments";
import { acceptOffer } from "@/lib/waitlist";
import { upsertCustomer } from "@/lib/customers";
import { daySlots } from "@/lib/availability";
import { makeBusiness, say, ids, lastOut } from "./helpers";

const tz = "Europe/Madrid";
const L = (x: string) => DateTime.fromISO(x, { zone: tz }).toJSDate();

let F: Awaited<ReturnType<typeof makeBusiness>>;
beforeEach(async () => {
  setNow(L("2026-12-14T10:00")); // lunes
  F = await makeBusiness();
});
afterAll(() => setNow(null));

async function bookViaBot(phone: string, day: string, opts: { name?: string; pickIndex?: number } = {}) {
  let r = await say(F.b.id, phone, "Hola");
  expect(ids(r[0])).toContain("menu:book");
  r = await say(F.b.id, phone, { reply: "menu:book" });
  expect(ids(r[0])).toContain(`svc:${F.corte.id}`);
  r = await say(F.b.id, phone, { reply: `svc:${F.corte.id}` });
  expect(ids(r[0])).toEqual([`staff:${F.marta.id}`, `staff:${F.javi.id}`, "staff:any"]);
  r = await say(F.b.id, phone, { reply: `staff:${F.marta.id}` });
  expect(ids(r[0])).toContain(`day:${day}`);
  r = await say(F.b.id, phone, { reply: `day:${day}` });
  const times = ids(r[0]).filter((x) => x.startsWith("time:"));
  expect(times.length).toBeGreaterThan(0);
  expect(times.length).toBeLessThanOrEqual(9);
  expect(ids(r[0]).at(-1)).toBe(`wait:${day}`);
  const pick = times[opts.pickIndex ?? 0];
  r = await say(F.b.id, phone, { reply: pick });
  if (r[0].kind === "text" && /nombre/.test(r[0].body)) {
    r = await say(F.b.id, phone, opts.name ?? "Laura Gómez");
    expect(ids(r[0])).toEqual(["privacy:ok", "privacy:no"]);
    r = await say(F.b.id, phone, { reply: "privacy:ok" });
  }
  expect(ids(r[0])).toEqual(["confirm:yes", "confirm:change"]);
  r = await say(F.b.id, phone, { reply: "confirm:yes" });
  return { replies: r, start: new Date(Number(pick.split(":")[1])) };
}

describe("reserva por WhatsApp", () => {
  it("flujo completo, recordatorio y confirmación en un toque", async () => {
    const { replies, start } = await bookViaBot("34600000001", "2026-12-16");
    expect(replies[0].kind).toBe("text");
    expect((replies[0] as { body: string }).body).toMatch(/Cita confirmada/);
    expect(replies[1].kind).toBe("document");
    const [a] = await db.select().from(s.appointments).where(eq(s.appointments.businessId, F.b.id));
    expect(a.startAt.getTime()).toBe(start.getTime());
    expect(a.status).toBe("pending");
    const rem = await db.select().from(s.reminders).where(eq(s.reminders.appointmentId, a.id));
    expect(rem.map((r) => r.kind).sort()).toEqual(["first", "second"]);

    // Llega la hora del aviso de 24 h
    setNow(new Date(a.startAt.getTime() - 24 * 3600_000));
    const t = await runTick();
    expect(t.reminders.sent).toBe(1);
    const out = await lastOut(F.b.id, "34600000001");
    expect(out.kind).toBe("template");
    expect(out.body).toMatch(/Te recordamos tu cita en Peluquería Test mañana/);
    const r = await say(F.b.id, "34600000001", { reply: `r_confirm:${a.id}` });
    expect((r[0] as { body: string }).body).toMatch(/te esperamos/);
    const [a2] = await db.select().from(s.appointments).where(eq(s.appointments.id, a.id));
    expect(a2.status).toBe("confirmed");

    // El de 2 h no se envía porque ya confirmó
    setNow(new Date(a.startAt.getTime() - 2 * 3600_000));
    const t2 = await runTick();
    expect(t2.reminders.sent).toBe(0);
    const rem2 = await db.select().from(s.reminders).where(and(eq(s.reminders.appointmentId, a.id), eq(s.reminders.kind, "second")));
    expect(rem2[0].status).toBe("skipped");
  });

  it("el bot y el panel ven los mismos huecos y no hay dobles reservas", async () => {
    const c1 = await upsertCustomer(F.b.id, "34600000002", "Ana");
    const c2 = await upsertCustomer(F.b.id, "34600000003", "Bea");
    const start = L("2026-12-16T10:00");
    const results = await Promise.allSettled([
      createAppointment({ business: F.b, customerId: c1.id, staffId: F.marta.id, serviceId: F.corte.id, start, source: "manual", check: "none" }),
      createAppointment({ business: F.b, customerId: c2.id, staffId: F.marta.id, serviceId: F.corte.id, start, source: "manual", check: "none" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    const rej = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rej.reason).toBeInstanceOf(SlotTakenError);
    const slots = await daySlots(F.b, F.corte, [F.marta], "2026-12-16");
    const times = slots.map((x) => DateTime.fromJSDate(x.start, { zone: tz }).toFormat("HH:mm"));
    expect(times).not.toContain("10:00");
    expect(times).not.toContain("09:30"); // 9:30 + 45 min pisaría la cita de las 10:00
    expect(times).toContain("10:45");
    expect(times).not.toContain("13:30"); // cerraría a las 14:15
    expect(times).toContain("13:15");
  });

  it("cancelar ofrece el hueco a la lista de espera y el primero que acepta se lo queda", async () => {
    const day = "2026-12-16";
    // B se apunta a la lista de espera por WhatsApp
    await say(F.b.id, "34600000020", "hola");
    await say(F.b.id, "34600000020", { reply: "menu:book" });
    await say(F.b.id, "34600000020", { reply: `svc:${F.corte.id}` });
    await say(F.b.id, "34600000020", { reply: `staff:any` });
    await say(F.b.id, "34600000020", { reply: `day:${day}` });
    let r = await say(F.b.id, "34600000020", { reply: `wait:${day}` });
    expect(ids(r[0])).toEqual(["pod:morning", "pod:afternoon", "pod:any"]);
    r = await say(F.b.id, "34600000020", { reply: "pod:morning" });
    r = await say(F.b.id, "34600000020", "Bea Ruiz");
    r = await say(F.b.id, "34600000020", { reply: "privacy:ok" });
    expect((r[0] as { body: string }).body).toMatch(/lista de espera/);
    // C también, después
    const cC = await upsertCustomer(F.b.id, "34600000021", "Carla");
    await db.insert(s.waitlistEntries).values({ businessId: F.b.id, customerId: cC.id, serviceId: F.corte.id, date: day, partOfDay: "any" });

    // A tiene cita a las 10:00 y la cancela desde el recordatorio
    const cA = await upsertCustomer(F.b.id, "34600000010", "Alba");
    const a = await createAppointment({ business: F.b, customerId: cA.id, staffId: F.marta.id, serviceId: F.corte.id, start: L(`${day}T10:00`), source: "whatsapp" });
    r = await say(F.b.id, "34600000010", { reply: `r_cancel:${a.id}` });
    expect((r[0] as { body: string }).body).toMatch(/Cita cancelada/);

    // B (primera de la lista) recibe la oferta
    const offer = await lastOut(F.b.id, "34600000020");
    expect(offer.kind).toBe("template");
    expect(offer.body).toMatch(/se ha liberado un hueco/);
    const yes = (offer.payload as { buttons: { id: string }[] }).buttons[0].id;
    expect(yes).toMatch(/^wl_yes:/);
    // Mientras tanto el hueco no se ofrece por el bot a otros
    const slots = await daySlots(F.b, F.corte, [F.marta], day);
    expect(slots.some((x) => x.start.getTime() === a.startAt.getTime())).toBe(false);

    // La oferta caduca a los 15 min → pasa a Carla
    setNow(L("2026-12-14T10:16"));
    await runTick();
    const offerC = await lastOut(F.b.id, "34600000021");
    expect(offerC.body).toMatch(/se ha liberado un hueco/);
    const yesC = (offerC.payload as { buttons: { id: string }[] }).buttons[0].id;

    // Las dos aceptan a la vez: gana una sola
    const [, e1, s1] = yes.split(":");
    const [, e2, s2] = yesC.split(":");
    const res = await Promise.all([acceptOffer(Number(e1), Number(s1)), acceptOffer(Number(e2), Number(s2))]);
    expect(res.filter((x) => x.ok).length).toBe(1);
    const active = await db.select().from(s.appointments).where(and(eq(s.appointments.businessId, F.b.id), eq(s.appointments.status, "confirmed")));
    expect(active.length).toBe(1);
    expect(active[0].source).toBe("waitlist");
    const [slot] = await db.select().from(s.freedSlots).where(eq(s.freedSlots.businessId, F.b.id));
    expect(slot.status).toBe("filled");
  });

  it("si nadie acepta en 1 h, el hueco vuelve a la agenda", async () => {
    const day = "2026-12-16";
    const c = await upsertCustomer(F.b.id, "34600000030", "Dani");
    await db.insert(s.waitlistEntries).values({ businessId: F.b.id, customerId: c.id, serviceId: F.corte.id, date: day });
    const cA = await upsertCustomer(F.b.id, "34600000031", "Eva");
    const a = await createAppointment({ business: F.b, customerId: cA.id, staffId: F.marta.id, serviceId: F.corte.id, start: L(`${day}T11:00`), source: "manual" });
    await cancelAppointment(a.id, "business");
    expect((await lastOut(F.b.id, "34600000031")).body).toMatch(/ha tenido que cancelar/);
    setNow(L("2026-12-14T11:01"));
    await runTick();
    const [slot] = await db.select().from(s.freedSlots).where(eq(s.freedSlots.businessId, F.b.id));
    expect(slot.status).toBe("released");
    const slots = await daySlots(F.b, F.corte, [F.marta], day);
    expect(slots.some((x) => x.start.getTime() === a.startAt.getTime())).toBe(true);
  });

  it("cambiar hora libera la antigua solo al confirmar la nueva", async () => {
    const c = await upsertCustomer(F.b.id, "34600000040", "Fran");
    await db.update(s.customers).set({ consentAt: new Date() }).where(eq(s.customers.id, c.id));
    const a = await createAppointment({ business: F.b, customerId: c.id, staffId: F.marta.id, serviceId: F.corte.id, start: L("2026-12-16T10:00"), source: "whatsapp" });
    let r = await say(F.b.id, c.phone, { reply: `r_change:${a.id}` });
    const t = ids(r[0]).filter((x) => x.startsWith("time:"));
    // La hora actual se ofrece como libre para él (excluye su propia cita)
    const [still] = await db.select().from(s.appointments).where(eq(s.appointments.id, a.id));
    expect(still.status).toBe("pending");
    const target = t.find((x) => DateTime.fromMillis(Number(x.split(":")[1]), { zone: tz }).toFormat("HH:mm") >= "16:00")!;
    r = await say(F.b.id, c.phone, { reply: target });
    expect(ids(r[0])).toEqual(["confirm:yes", "confirm:change"]);
    r = await say(F.b.id, c.phone, { reply: "confirm:yes" });
    const all = await db.select().from(s.appointments).where(eq(s.appointments.customerId, c.id));
    expect(all.find((x) => x.id === a.id)!.status).toBe("cancelled");
    const nu = all.find((x) => x.id !== a.id)!;
    expect(nu.status).toBe("confirmed");
    expect(nu.rescheduledFrom).toBe(a.id);
  });

  it("no deja cancelar por WhatsApp con menos de 2 h", async () => {
    const c = await upsertCustomer(F.b.id, "34600000050", "Gina");
    const a = await createAppointment({ business: F.b, customerId: c.id, staffId: F.marta.id, serviceId: F.corte.id, start: L("2026-12-14T11:30"), source: "manual", check: "hours" });
    const r = await say(F.b.id, c.phone, "quiero cancelar");
    expect(ids(r[0])).toContain(`appt_cancel:${a.id}`);
    const r2 = await say(F.b.id, c.phone, { reply: `appt_cancel:${a.id}` });
    expect((r2[0] as { body: string }).body).toMatch(/menos de 2 h/);
  });

  it("«Hablar con el negocio» pausa el bot", async () => {
    await say(F.b.id, "34600000060", "hola");
    const r = await say(F.b.id, "34600000060", { reply: "menu:human" });
    expect((r[0] as { body: string }).body).toMatch(/aviso a/);
    const r2 = await say(F.b.id, "34600000060", "¿tenéis aparcamiento?");
    expect(r2.length).toBe(0);
    const [conv] = await db.select().from(s.conversations).where(eq(s.conversations.businessId, F.b.id));
    expect(conv.needsHuman).toBe(true);
  });
});
