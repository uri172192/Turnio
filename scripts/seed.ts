/**
 * Datos de demostración: «Peluquería Marta» con Marta y Javi, servicios, horarios,
 * clientes, citas de esta semana, historial para Resultados y lista de espera.
 * Usuario: demo@turnio.app / demo1234
 */
import "dotenv/config";
import { DateTime } from "luxon";
import { eq } from "drizzle-orm";
import { db, sql } from "../src/lib/db";
import * as s from "../src/lib/db/schema";
import { hashPassword } from "../src/lib/auth-core";
import { scheduleReminders } from "../src/lib/reminders";

const TZ = "Europe/Madrid";

async function main() {
  const existing = await db.select().from(s.users).where(eq(s.users.email, "demo@turnio.app"));
  if (existing.length) {
    if (!process.argv.includes("--reset")) {
      console.log("La demo ya existe. Usa `npm run db:seed -- --reset` para recrearla.");
      return sql.end();
    }
    await db.delete(s.businesses).where(eq(s.businesses.id, existing[0].businessId));
  }

  const [b] = await db.insert(s.businesses).values({
    name: "Peluquería Marta", slug: "peluqueria-marta-" + Math.random().toString(36).slice(2, 6), sector: "peluqueria",
    address: "Carrer de Mallorca 123, Barcelona", contactPhone: "+34 931 234 567", timezone: TZ,
    waDisplayPhone: "+34 600 000 000", plan: "equipo", onboarded: true,
    trialEndsAt: DateTime.now().plus({ days: 10 }).toJSDate(),
  }).returning();
  await db.insert(s.users).values({ businessId: b.id, email: "demo@turnio.app", name: "Marta", passwordHash: await hashPassword("demo1234") });

  const svc = await db.insert(s.services).values([
    { businessId: b.id, name: "Corte mujer", durationMin: 45, priceCents: 2800, sort: 1 },
    { businessId: b.id, name: "Corte hombre", durationMin: 30, priceCents: 1600, sort: 2 },
    { businessId: b.id, name: "Corte y peinado", durationMin: 60, priceCents: 3500, sort: 3 },
    { businessId: b.id, name: "Tinte", durationMin: 90, priceCents: 4500, bufferMin: 15, sort: 4 },
    { businessId: b.id, name: "Mechas", durationMin: 120, priceCents: 6500, bufferMin: 15, sort: 5 },
  ]).returning();
  const S = Object.fromEntries(svc.map((x) => [x.name, x]));
  const [marta, javi] = await db.insert(s.staff).values([
    { businessId: b.id, name: "Marta", color: "#0E5A5F", sort: 1 },
    { businessId: b.id, name: "Javi", color: "#E8603C", sort: 2, serviceIds: [S["Corte hombre"].id, S["Corte mujer"].id] },
  ]).returning();
  const hours = [];
  for (const st of [marta, javi]) {
    for (let wd = 1; wd <= 5; wd++) {
      hours.push({ businessId: b.id, staffId: st.id, weekday: wd, startTime: "09:00", endTime: "14:00" });
      hours.push({ businessId: b.id, staffId: st.id, weekday: wd, startTime: "15:00", endTime: "20:00" });
    }
    hours.push({ businessId: b.id, staffId: st.id, weekday: 6, startTime: "09:00", endTime: "14:00" });
  }
  await db.insert(s.workingHours).values(hours);

  const people = [
    ["Laura Gómez", "34600111001"], ["Pedro Ruiz", "34600111002"], ["Ana Martín", "34600111003"], ["Nuria Pons", "34600111004"],
    ["Carmen Vidal", "34600111005"], ["Jordi Puig", "34600111006"], ["Sergio Pérez", "34600111007"], ["Lucía Ferrer", "34600111008"],
    ["Marina Sanz", "34600111009"], ["Pilar García", "34600111010"], ["Óscar López", "34600111011"], ["Raúl Soler", "34600111012"],
  ];
  const cs = await db.insert(s.customers).values(people.map(([name, phone]) => ({ businessId: b.id, name, phone, consentAt: new Date() }))).returning();
  const C = Object.fromEntries(cs.map((c) => [c.name.split(" ")[0], c]));

  const today = DateTime.now().setZone(TZ).startOf("day");
  // Si hoy es domingo, la demo usa el lunes como «hoy».
  const base = today.weekday === 7 ? today.plus({ days: 1 }) : today;
  const at = (d: DateTime, t: string) => { const [h, m] = t.split(":").map(Number); return d.set({ hour: h, minute: m }).toJSDate(); };

  type Row = [string, typeof marta, string, string, s.AppointmentStatus, ("whatsapp" | "manual" | "waitlist")?];
  const todayRows: Row[] = [
    ["Laura", marta, "Corte mujer", "09:30", "attended"],
    ["Pedro", javi, "Corte hombre", "10:30", "confirmed", "waitlist"],
    ["Ana", marta, "Tinte", "11:15", "pending"],
    ["Carmen", marta, "Corte mujer", "13:00", "confirmed"],
    ["Jordi", javi, "Corte hombre", "16:00", "pending"],
    ["Sergio", marta, "Corte hombre", "17:30", "confirmed"],
    ["Lucía", marta, "Mechas", "18:00", "confirmed"],
    ["Raúl", javi, "Corte mujer", "18:30", "confirmed", "manual"],
  ];
  const insertDay = async (d: DateTime, rows: Row[]) => {
    for (const [who, st, sname, t, status, source] of rows) {
      const start = at(d, t);
      const [a] = await db.insert(s.appointments).values({
        businessId: b.id, customerId: C[who].id, staffId: st.id, serviceId: S[sname].id, startAt: start,
        endAt: new Date(start.getTime() + S[sname].durationMin * 60000), status, source: source ?? "whatsapp",
        priceCents: S[sname].priceCents, icsToken: crypto.randomUUID().replace(/-/g, ""),
        confirmedAt: status === "confirmed" ? new Date() : null,
        createdAt: DateTime.fromJSDate(start).minus({ days: 3 }).toJSDate(),
      }).returning();
      if (status === "pending" && start > new Date()) await scheduleReminders(b, a, db, a.createdAt);
    }
  };
  await insertDay(base, todayRows);
  await insertDay(base.plus({ days: 1 }), [
    ["Marina", marta, "Corte mujer", "10:00", "pending"], ["Óscar", javi, "Corte hombre", "11:00", "pending"],
    ["Pilar", marta, "Tinte", "16:00", "pending"], ["Laura", marta, "Corte y peinado", "17:30", "pending"],
  ]);
  await insertDay(base.plus({ days: 2 }), [
    ["Nuria", marta, "Corte mujer", "09:30", "pending"], ["Jordi", javi, "Corte hombre", "12:00", "pending"], ["Carmen", marta, "Mechas", "16:00", "pending"],
  ]);

  // Historial de 8 semanas: las 2 primeras sin recordatorios (más no-shows).
  const names = Object.keys(C);
  let k = 0;
  for (let w = 8; w >= 1; w--) {
    const weekStart = base.minus({ weeks: w }).startOf("week");
    const rate = w > 5 ? 0.18 : w > 3 ? 0.08 : 0.04;
    for (let dd = 0; dd < 5; dd++) {
      const d = weekStart.plus({ days: dd });
      for (const [i, t] of ["09:30", "11:00", "12:30", "16:00", "17:30", "19:00"].entries()) {
        const who = C[names[(k++) % names.length]];
        const st = i % 2 ? javi : marta;
        const sv = st === javi ? S["Corte hombre"] : S["Corte mujer"];
        const r = ((k * 7919) % 100) / 100;
        const status: s.AppointmentStatus = r < rate ? "no_show" : r < rate + 0.06 ? "cancelled" : "attended";
        const start = at(d, t);
        await db.insert(s.appointments).values({
          businessId: b.id, customerId: who.id, staffId: st.id, serviceId: sv.id, startAt: start,
          endAt: new Date(start.getTime() + sv.durationMin * 60000), status, priceCents: sv.priceCents,
          source: r > 0.7 ? "manual" : r > 0.62 && w <= 5 ? "waitlist" : "whatsapp",
          cancelledAt: status === "cancelled" ? new Date(start.getTime() - 20 * 3600000) : null,
          cancelledBy: status === "cancelled" ? "customer" : null,
          confirmedAt: w <= 5 && r > 0.25 ? new Date(start.getTime() - 22 * 3600000) : null,
          icsToken: crypto.randomUUID().replace(/-/g, ""), createdAt: new Date(start.getTime() - 4 * 86400000),
        });
        if (status === "no_show") await db.update(s.customers).set({ noShowCount: who.noShowCount + 1 }).where(eq(s.customers.id, who.id)).then(() => { who.noShowCount++; });
        if (w <= 5 && status !== "cancelled") {
          const [ap] = await db.select({ id: s.appointments.id }).from(s.appointments).where(eq(s.appointments.startAt, start)).limit(1);
          await db.insert(s.reminders).values({ businessId: b.id, appointmentId: ap.id, kind: "first", scheduledAt: new Date(start.getTime() - 86400000), status: "sent", sentAt: new Date(start.getTime() - 86400000), deliveryStatus: "read" });
        }
      }
    }
  }

  // Lista de espera
  const iso = (d: DateTime) => d.toISODate()!;
  await db.insert(s.waitlistEntries).values([
    { businessId: b.id, customerId: C["Marina"].id, serviceId: S["Corte mujer"].id, date: iso(base), partOfDay: "morning" },
    { businessId: b.id, customerId: C["Sergio"].id, serviceId: S["Corte hombre"].id, date: iso(base.plus({ days: 2 })), partOfDay: "afternoon" },
    { businessId: b.id, customerId: C["Pilar"].id, serviceId: S["Tinte"].id, date: iso(base.plus({ days: 3 })), partOfDay: "any" },
    { businessId: b.id, customerId: C["Óscar"].id, serviceId: S["Corte hombre"].id, date: iso(base.plus({ days: 4 })), partOfDay: "morning" },
  ]);
  await db.insert(s.activityLog).values([
    { businessId: b.id, kind: "slot_recovered", text: "Hueco de las 10:30 recuperado: aceptado por Pedro Ruiz.", createdAt: at(base, "09:40") },
  ]);
  console.log(`Demo creada: «${b.name}». Entra con demo@turnio.app / demo1234`);
  await sql.end();
}
main().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
