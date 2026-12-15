/**
 * Motor de conversación del bot de WhatsApp. Entiende palabras clave sencillas
 * («hola», «cita», «cancelar») y todo lo demás se guía con botones y listas.
 * Lo usan igual el webhook de Meta y el simulador.
 */
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { db } from "../db";
import { appointments, conversations, customers, messages, services, staff, type Business, type Conversation, type Customer } from "../db/schema";
import { activeServices, activeStaff, logActivity, settingsOf, staffDoesService } from "../business";
import { daySlots, type Slot } from "../availability";
import {
  canCustomerModify, cancelAppointment, confirmAppointment, createAppointment, getAppointmentDetail,
  rescheduleAppointment, SlotTakenError,
} from "../appointments";
import { acceptOffer, declineOffer, joinWaitlist } from "../waitlist";
import { firstName, getConversation, prettyPhone, upsertCustomer } from "../customers";
import { addDaysIso, dayLabel, euros, hhmm, isoDate, longDayLabel, now as clock, shortDayLabel, whenPhrase } from "../time";
import { sendMessage } from "../whatsapp/client";
import { clip, type InMessage, type OutMessage } from "../whatsapp/types";
import { appointmentSummary, bookingConfirmedMessages, PRIVACY_TEXT } from "./texts";

type Data = {
  serviceId?: number;
  staffId?: number | "any";
  date?: string;
  start?: number;
  slotStaffId?: number;
  daysFrom?: string;
  rescheduleId?: number;
  waitDate?: string;
  pending?: "confirm" | "waitlist";
  profileName?: string;
};

type Ctx = {
  b: Business;
  customer: Customer;
  conv: Conversation;
  data: Data;
  out: OutMessage[];
};

const MAX_TIME_ROWS = 9;

export async function handleInbound(b: Business, msg: InMessage) {
  const t = clock();
  let customer = await upsertCustomer(b.id, msg.from);
  await db.insert(messages).values({
    businessId: b.id, customerId: customer.id, phone: customer.phone, direction: "in", author: "customer",
    kind: msg.replyId ? "reply" : "text", body: msg.replyTitle ?? msg.text ?? "",
    payload: msg.replyId ? { replyId: msg.replyId } : {}, waMessageId: msg.waMessageId ?? null, status: "received",
  });
  const conv = await getConversation(b.id, customer.id);
  const ctx: Ctx = { b, customer, conv, data: { ...(conv.data as Data) }, out: [] };
  if (msg.profileName) ctx.data.profileName = msg.profileName;
  let step = conv.step;

  const paused = conv.pausedUntil && conv.pausedUntil > t;
  const isActionReply = !!msg.replyId && /^(r_|wl_|appt)/.test(msg.replyId);
  if (paused && !isActionReply) {
    // El negocio está atendiendo esta conversación a mano.
    await db.update(conversations).set({ lastInboundAt: t, lastActivityAt: t, needsHuman: true }).where(eq(conversations.id, conv.id));
    return { step, replies: [] as OutMessage[] };
  }

  try {
    step = await route(ctx, msg, step);
  } catch (e) {
    console.error("[bot] error", e);
    ctx.out.push({ kind: "text", body: "Ups, algo ha fallado por nuestra parte. Escribe «hola» para empezar de nuevo o «hablar» para que te atienda una persona." });
    step = "idle";
    ctx.data = {};
  }

  customer = ctx.customer;
  await db.update(conversations).set({ step, data: ctx.data, lastInboundAt: t, lastActivityAt: t }).where(eq(conversations.id, conv.id));
  for (const m of ctx.out) await sendMessage(b, customer.phone, m, { customerId: customer.id });
  return { step, replies: ctx.out };
}

const KEYWORDS: [RegExp, string][] = [
  [/\b(cancel|anul)/i, "kw:cancel"],
  [/\bmis citas?\b|\bmi cita\b/i, "menu:mine"],
  [/\b(cambi|mover)/i, "menu:mine"],
  [/\b(humano|persona|hablar|llamar|ayuda)\b/i, "menu:human"],
  [/\b(cita|reserv|hora|turno|pedir)/i, "menu:book"],
  [/\b(hola|buenas|buenos|hey|men[uú]|empezar|inicio|ola)\b/i, "menu:main"],
];

async function route(ctx: Ctx, msg: InMessage, step: string): Promise<string> {
  // 1) Texto libre en el paso del nombre
  if (!msg.replyId && step === "ask_name") {
    const name = (msg.text ?? "").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 60 || /^\d+$/.test(name)) {
      ctx.out.push({ kind: "text", body: "¿Me dices tu nombre y apellido? (por ejemplo, «Laura Gómez»)" });
      return "ask_name";
    }
    const [c] = await db.update(customers).set({ name }).where(eq(customers.id, ctx.customer.id)).returning();
    ctx.customer = c;
    return afterIdentity(ctx);
  }

  let id = msg.replyId ?? "";
  if (!id) {
    const text = msg.text ?? "";
    id = KEYWORDS.find(([re]) => re.test(text))?.[1] ?? "";
    if (!id) {
      if (step !== "idle" && step !== "done") {
        ctx.out.push({ kind: "text", body: "Usa los botones de arriba para seguir, o escribe «hola» para volver al menú. 🙂" });
        return step;
      }
      id = "menu:main";
    }
  }

  const [kind, a1, a2] = id.split(":");
  switch (kind) {
    case "menu":
      if (a1 === "main") return sendMenu(ctx);
      if (a1 === "book") return startBooking(ctx);
      if (a1 === "mine") return sendMyAppointments(ctx);
      if (a1 === "human") return handOff(ctx);
      return sendMenu(ctx);
    case "kw":
      return sendMyAppointments(ctx, true);
    case "svc":
      ctx.data = { profileName: ctx.data.profileName, serviceId: Number(a1) };
      return sendStaff(ctx);
    case "staff":
      ctx.data.staffId = a1 === "any" ? "any" : Number(a1);
      return sendDays(ctx, isoDate(clock(), ctx.b.timezone));
    case "days":
      return sendDays(ctx, a1);
    case "day":
      ctx.data.date = a1;
      return sendTimes(ctx);
    case "time":
      ctx.data.start = Number(a1);
      ctx.data.slotStaffId = Number(a2);
      ctx.data.pending = "confirm";
      return afterIdentity(ctx);
    case "wait":
      ctx.data.waitDate = a1;
      ctx.data.pending = "waitlist";
      ctx.out.push({
        kind: "buttons",
        body: `Te apunto a la lista de espera del ${dayLabel(a1, ctx.b.timezone)}. ¿Qué franja te va mejor?`,
        buttons: [{ id: "pod:morning", title: "Mañana" }, { id: "pod:afternoon", title: "Tarde" }, { id: "pod:any", title: "Me da igual" }],
      });
      return "waitlist_pod";
    case "pod":
      (ctx.data as Data & { pod?: string }).pod = a1;
      return afterIdentity(ctx);
    case "privacy":
      if (a1 === "ok") {
        const [c] = await db.update(customers).set({ consentAt: clock() }).where(eq(customers.id, ctx.customer.id)).returning();
        ctx.customer = c;
        return afterIdentity(ctx);
      }
      ctx.data = {};
      ctx.out.push({ kind: "text", body: "Entendido. Sin aceptar no podemos guardar la reserva. Si cambias de idea, escribe «hola». También puedes llamar al negocio" + (ctx.b.contactPhone ? ` al ${ctx.b.contactPhone}` : "") + "." });
      return "idle";
    case "confirm":
      if (a1 === "yes") return confirmBooking(ctx);
      if (ctx.data.rescheduleId) return sendDays(ctx, isoDate(clock(), ctx.b.timezone));
      return startBooking(ctx);
    case "r_confirm":
      return reminderConfirm(ctx, Number(a1));
    case "r_cancel":
    case "appt_cancel":
      return customerCancel(ctx, Number(a1));
    case "r_change":
    case "appt_change":
      return startReschedule(ctx, Number(a1));
    case "appt":
      return sendOneAppointment(ctx, Number(a1));
    case "wl_yes": {
      const r = await acceptOffer(Number(a1), Number(a2));
      if (!r.ok) ctx.out.push({ kind: "text", body: "Vaya, ese hueco ya se ha ocupado. Sigues en la lista y te avisamos si se libera otro. 🙏" });
      // Si se ha aceptado, acceptOffer ya envía la confirmación.
      return "idle";
    }
    case "wl_no":
      await declineOffer(Number(a1), Number(a2));
      ctx.out.push({ kind: "text", body: "Sin problema, sigues en la lista para otros huecos." });
      return "idle";
    default:
      return sendMenu(ctx);
  }
}

/* ───────────── pasos ───────────── */

async function sendMenu(ctx: Ctx) {
  const st = settingsOf(ctx.b);
  ctx.data = { profileName: ctx.data.profileName };
  const hi = firstName(ctx.customer.name);
  ctx.out.push({
    kind: "buttons",
    body: st.welcomeText || `¡Hola${hi ? " " + hi : ""}! 👋 Soy el asistente de ${ctx.b.name}.\n¿Qué quieres hacer?`,
    buttons: [{ id: "menu:book", title: "Reservar cita" }, { id: "menu:mine", title: "Mis citas" }, { id: "menu:human", title: "Hablar con negocio" }],
  });
  return "menu";
}

async function startBooking(ctx: Ctx) {
  if (ctx.customer.blocked) {
    ctx.out.push({
      kind: "buttons",
      body: `Para reservar, habla directamente con ${ctx.b.name}.`,
      buttons: [{ id: "menu:human", title: "Hablar con negocio" }],
    });
    return "idle";
  }
  ctx.data = { profileName: ctx.data.profileName };
  const svcs = await activeServices(ctx.b.id);
  if (!svcs.length) {
    ctx.out.push({ kind: "text", body: "Ahora mismo no hay servicios disponibles para reservar por aquí." });
    return "idle";
  }
  if (svcs.length === 1) {
    ctx.data.serviceId = svcs[0].id;
    return sendStaff(ctx);
  }
  ctx.out.push({
    kind: "list",
    body: "¿Qué servicio quieres?",
    button: "Ver servicios",
    sections: [{
      title: "Servicios",
      rows: svcs.slice(0, 10).map((s) => ({ id: `svc:${s.id}`, title: clip(s.name, 24), description: `${s.durationMin} min${s.priceCents ? " · " + euros(s.priceCents) : ""}` })),
    }],
  });
  return "choose_service";
}

async function sendStaff(ctx: Ctx) {
  const all = await activeStaff(ctx.b.id);
  const able = all.filter((s) => staffDoesService(s, ctx.data.serviceId!));
  if (able.length <= 1) {
    ctx.data.staffId = able[0]?.id ?? "any";
    return sendDays(ctx, isoDate(clock(), ctx.b.timezone));
  }
  ctx.out.push({
    kind: "list",
    body: "¿Con quién?",
    button: "Elegir profesional",
    sections: [{ title: "Equipo", rows: [...able.slice(0, 9).map((s) => ({ id: `staff:${s.id}`, title: clip(s.name, 24) })), { id: "staff:any", title: "Me da igual" }] }],
  });
  return "choose_staff";
}

async function staffFor(ctx: Ctx) {
  const all = await activeStaff(ctx.b.id);
  const sid = ctx.data.staffId;
  return sid && sid !== "any" ? all.filter((s) => s.id === sid) : all;
}

async function sendDays(ctx: Ctx, fromIso: string) {
  const [svc] = await db.select().from(services).where(eq(services.id, ctx.data.serviceId!));
  const list = await staffFor(ctx);
  const st = settingsOf(ctx.b);
  const today = isoDate(clock(), ctx.b.timezone);
  const lastDay = addDaysIso(today, st.maxDaysAhead);
  const found: { date: string; n: number }[] = [];
  let d = fromIso < today ? today : fromIso;
  // Los próximos 7 días con hueco (buscando como mucho 3 semanas hacia delante).
  for (let i = 0; i < 21 && found.length < 7 && d <= lastDay; i++, d = addDaysIso(d, 1)) {
    const slots = await daySlots(ctx.b, svc, list, d, { excludeAppointmentId: ctx.data.rescheduleId });
    if (slots.length) found.push({ date: d, n: slots.length });
  }
  if (!found.length) {
    ctx.out.push({
      kind: "buttons",
      body: fromIso === today ? "Lo siento, no quedan huecos libres en las próximas semanas para ese servicio." : "No hay más huecos libres en esas fechas.",
      buttons: [{ id: "wait:" + (fromIso === today ? addDaysIso(today, 1) : fromIso), title: "Avísame si se libera" }, { id: "menu:human", title: "Hablar con negocio" }],
    });
    return "choose_day";
  }
  const nextFrom = addDaysIso(found[found.length - 1].date, 1);
  const rows = found.map((f) => ({ id: `day:${f.date}`, title: shortDayLabel(f.date), description: `${f.n} ${f.n === 1 ? "hora libre" : "horas libres"}` }));
  if (nextFrom <= lastDay) rows.push({ id: `days:${nextFrom}`, title: "Otra semana", description: "Ver días siguientes" });
  ctx.out.push({
    kind: "list",
    body: ctx.data.rescheduleId ? "¿Qué día te va mejor para la nueva cita?" : `${svc.name}. ¿Qué día te va bien?`,
    button: "Ver días",
    sections: [{ title: "Días con hueco", rows }],
  });
  return "choose_day";
}

function spread<T>(arr: T[], n: number) {
  if (arr.length <= n) return arr;
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(arr[Math.round((i * (arr.length - 1)) / (n - 1))]);
  return out;
}

async function sendTimes(ctx: Ctx, prefix = "") {
  const [svc] = await db.select().from(services).where(eq(services.id, ctx.data.serviceId!));
  const list = await staffFor(ctx);
  const slots: Slot[] = await daySlots(ctx.b, svc, list, ctx.data.date!, { excludeAppointmentId: ctx.data.rescheduleId });
  const tz = ctx.b.timezone;
  if (!slots.length) {
    ctx.out.push({
      kind: "buttons",
      body: (prefix ? prefix + "\n\n" : "") + `Ya no quedan horas libres el ${dayLabel(ctx.data.date!, tz)}.`,
      buttons: [{ id: `wait:${ctx.data.date}`, title: "Avísame si se libera" }, { id: `days:${addDaysIso(ctx.data.date!, 1)}`, title: "Otro día" }],
    });
    return "choose_time";
  }
  const names = new Map(list.map((s) => [s.id, s.name]));
  const pick = spread(slots, MAX_TIME_ROWS);
  const rows = pick.map((s) => ({
    id: `time:${s.start.getTime()}:${s.staffIds[0]}`,
    title: hhmm(s.start, tz),
    description: ctx.data.staffId === "any" && list.length > 1 ? `Con ${names.get(s.staffIds[0])}` : undefined,
  }));
  rows.push({ id: `wait:${ctx.data.date}`, title: "Avísame si se libera", description: "Si ninguna hora te encaja" });
  ctx.out.push({
    kind: "list",
    body: (prefix ? prefix + "\n\n" : "") + `Horas libres el ${dayLabel(ctx.data.date!, tz)}:`,
    button: "Ver horas",
    sections: [{ title: "Horas libres", rows }],
  });
  return "choose_time";
}

/** La primera vez pide el nombre y la aceptación de privacidad; luego sigue. */
async function afterIdentity(ctx: Ctx): Promise<string> {
  if (!ctx.customer.name) {
    const suggestion = ctx.data.profileName ? ` (¿eres ${ctx.data.profileName}?)` : "";
    ctx.out.push({ kind: "text", body: `¿A nombre de quién hago la reserva? Escribe tu nombre y apellido${suggestion}.` });
    return "ask_name";
  }
  if (!ctx.customer.consentAt) {
    ctx.out.push({ kind: "buttons", body: PRIVACY_TEXT, buttons: [{ id: "privacy:ok", title: "Acepto" }, { id: "privacy:no", title: "No acepto" }] });
    return "privacy";
  }
  if (ctx.data.pending === "waitlist") return finishWaitlist(ctx);
  return sendSummary(ctx);
}

async function sendSummary(ctx: Ctx) {
  const [svc] = await db.select().from(services).where(eq(services.id, ctx.data.serviceId!));
  const [stf] = await db.select().from(staff).where(eq(staff.id, ctx.data.slotStaffId!));
  const start = new Date(ctx.data.start!);
  const day = longDayLabel(start, ctx.b.timezone);
  ctx.out.push({
    kind: "buttons",
    body: `${ctx.data.rescheduleId ? "Nueva hora" : "Resumen de tu cita"}:\n${svc.name} con ${stf.name}\n${day.charAt(0).toUpperCase() + day.slice(1)} a las ${hhmm(start, ctx.b.timezone)}${svc.priceCents ? `\n${euros(svc.priceCents)}` : ""}\nA nombre de ${ctx.customer.name}\n\n¿Lo confirmamos?`,
    buttons: [{ id: "confirm:yes", title: "Confirmar" }, { id: "confirm:change", title: "Cambiar" }],
  });
  return "confirm";
}

async function confirmBooking(ctx: Ctx) {
  const d = ctx.data;
  if (!d.serviceId || !d.start || !d.slotStaffId) return sendMenu(ctx);
  const start = new Date(d.start);
  try {
    let apptId: number;
    if (d.rescheduleId) {
      const a = await rescheduleAppointment(d.rescheduleId, start, d.slotStaffId, "customer");
      apptId = a.id;
    } else {
      const bookedEarly = start.getTime() - clock().getTime() >= settingsOf(ctx.b).reminderFirstHours * 3_600_000;
      const a = await createAppointment({
        business: ctx.b, customerId: ctx.customer.id, staffId: d.slotStaffId, serviceId: d.serviceId, start,
        source: "whatsapp", status: bookedEarly ? "pending" : "confirmed", check: "strict",
      });
      apptId = a.id;
      await logActivity(ctx.b.id, "booked", `Nueva reserva por WhatsApp: ${ctx.customer.name}, ${whenPhrase(start, ctx.b.timezone)}.`, { appointmentId: a.id });
    }
    const detail = (await getAppointmentDetail(apptId))!;
    ctx.out.push(...bookingConfirmedMessages(ctx.b, detail));
    ctx.data = {};
    return "done";
  } catch (e) {
    if (e instanceof SlotTakenError) {
      ctx.data.start = undefined;
      return sendTimes(ctx, "Vaya, esa hora se acaba de ocupar. 😕 Elige otra:");
    }
    throw e;
  }
}

async function finishWaitlist(ctx: Ctx) {
  const d = ctx.data as Data & { pod?: "morning" | "afternoon" | "any" };
  await joinWaitlist({
    businessId: ctx.b.id, customerId: ctx.customer.id, serviceId: d.serviceId!,
    staffId: d.staffId && d.staffId !== "any" ? d.staffId : null, date: d.waitDate!, partOfDay: d.pod ?? "any",
  });
  const [svc] = await db.select().from(services).where(eq(services.id, d.serviceId!));
  await logActivity(ctx.b.id, "waitlist_join", `${ctx.customer.name || "Cliente"} se apuntó a la lista de espera (${svc.name}, ${dayLabel(d.waitDate!, ctx.b.timezone)}).`);
  ctx.out.push({ kind: "text", body: `¡Hecho! Estás en la lista de espera para ${svc.name} el ${dayLabel(d.waitDate!, ctx.b.timezone)}. Si se libera un hueco te escribimos por aquí. 👍` });
  ctx.data = {};
  return "done";
}

async function ownAppointment(ctx: Ctx, id: number) {
  const d = await getAppointmentDetail(id, ctx.b.id);
  return d && d.customer.id === ctx.customer.id ? d : null;
}

async function reminderConfirm(ctx: Ctx, id: number) {
  const d = await ownAppointment(ctx, id);
  if (!d || !["pending", "confirmed"].includes(d.appt.status)) {
    ctx.out.push({ kind: "text", body: "Esa cita ya no está activa. Escribe «cita» si quieres reservar otra." });
    return "idle";
  }
  if (d.appt.status === "pending") await confirmAppointment(id);
  ctx.out.push({ kind: "text", body: `¡Perfecto, te esperamos ${whenPhrase(d.appt.startAt, ctx.b.timezone)}! 😊` });
  return "idle";
}

function tooLateMessage(ctx: Ctx) {
  const h = settingsOf(ctx.b).cancelLimitHours;
  return `Queda menos de ${h} h para tu cita, así que no puedo cambiarla por aquí. Llama al negocio${ctx.b.contactPhone ? ` al ${ctx.b.contactPhone}` : ""}, por favor.`;
}

async function customerCancel(ctx: Ctx, id: number) {
  const d = await ownAppointment(ctx, id);
  if (!d || !["pending", "confirmed"].includes(d.appt.status)) {
    ctx.out.push({ kind: "text", body: "Esa cita ya estaba cancelada o ya ha pasado." });
    return "idle";
  }
  if (!canCustomerModify(ctx.b, d.appt)) {
    ctx.out.push({ kind: "text", body: tooLateMessage(ctx) });
    return "idle";
  }
  await cancelAppointment(id, "customer");
  ctx.out.push({ kind: "buttons", body: "Cita cancelada. ¡Gracias por avisar con tiempo!", buttons: [{ id: "menu:book", title: "Reservar otra" }] });
  return "idle";
}

async function startReschedule(ctx: Ctx, id: number) {
  const d = await ownAppointment(ctx, id);
  if (!d || !["pending", "confirmed"].includes(d.appt.status)) {
    ctx.out.push({ kind: "text", body: "Esa cita ya no está activa. Escribe «cita» para reservar otra." });
    return "idle";
  }
  if (!canCustomerModify(ctx.b, d.appt)) {
    ctx.out.push({ kind: "text", body: tooLateMessage(ctx) });
    return "idle";
  }
  ctx.data = { profileName: ctx.data.profileName, serviceId: d.appt.serviceId, staffId: d.appt.staffId, rescheduleId: d.appt.id };
  // Pasos 5 a 7: día, hora y confirmación. Si el día de la cita aún tiene horas, se ofrecen primero.
  const dateIso = isoDate(d.appt.startAt, ctx.b.timezone);
  const [svc] = await db.select().from(services).where(eq(services.id, d.appt.serviceId));
  const sameDay = await daySlots(ctx.b, svc, [d.staff], dateIso, { excludeAppointmentId: d.appt.id });
  if (sameDay.length > 1) {
    ctx.data.date = dateIso;
    return sendTimes(ctx, "Claro. Tu cita actual se mantiene hasta que confirmes la nueva.");
  }
  return sendDays(ctx, isoDate(clock(), ctx.b.timezone));
}

async function upcomingFor(ctx: Ctx) {
  return db.select().from(appointments).where(and(
    eq(appointments.businessId, ctx.b.id), eq(appointments.customerId, ctx.customer.id),
    inArray(appointments.status, ["pending", "confirmed"]), gt(appointments.startAt, clock()),
  )).orderBy(asc(appointments.startAt)).limit(10);
}

async function sendMyAppointments(ctx: Ctx, forCancel = false) {
  const list = await upcomingFor(ctx);
  if (!list.length) {
    ctx.out.push({ kind: "buttons", body: "No tienes citas pendientes.", buttons: [{ id: "menu:book", title: "Reservar cita" }] });
    return "idle";
  }
  if (list.length === 1) return sendOneAppointment(ctx, list[0].id, forCancel);
  const tz = ctx.b.timezone;
  const svcs = new Map((await activeServices(ctx.b.id)).map((s) => [s.id, s.name]));
  ctx.out.push({
    kind: "list",
    body: forCancel ? "¿Qué cita quieres cancelar?" : "Estas son tus próximas citas:",
    button: "Ver mis citas",
    sections: [{ title: "Próximas citas", rows: list.map((a) => ({ id: `appt:${a.id}`, title: `${shortDayLabel(isoDate(a.startAt, tz))} · ${hhmm(a.startAt, tz)}`, description: svcs.get(a.serviceId) ?? "" })) }],
  });
  return "my_appointments";
}

async function sendOneAppointment(ctx: Ctx, id: number, forCancel = false) {
  const d = await ownAppointment(ctx, id);
  if (!d) return sendMenu(ctx);
  ctx.out.push({
    kind: "buttons",
    body: `${forCancel ? "¿Quieres cancelar esta cita?" : "Tu próxima cita:"}\n${appointmentSummary(ctx.b, d)}`,
    buttons: [{ id: `appt_change:${d.appt.id}`, title: "Cambiar" }, { id: `appt_cancel:${d.appt.id}`, title: "Cancelar" }, { id: "menu:main", title: "Menú" }],
  });
  return "my_appointments";
}

async function handOff(ctx: Ctx) {
  const st = settingsOf(ctx.b);
  const until = new Date(clock().getTime() + st.humanPauseHours * 3_600_000);
  await db.update(conversations).set({ pausedUntil: until, needsHuman: true }).where(eq(conversations.id, ctx.conv.id));
  await logActivity(ctx.b.id, "handoff", `${ctx.customer.name || prettyPhone(ctx.customer.phone)} quiere hablar con el negocio.`, { customerId: ctx.customer.id });
  ctx.out.push({ kind: "text", body: `Perfecto, aviso a ${ctx.b.name}. Te contestarán por aquí en cuanto puedan. ✍️` });
  ctx.data = {};
  return "human";
}
