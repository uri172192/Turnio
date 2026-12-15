import type { Appointment, Business, Customer, Service, Staff } from "../db/schema";
import { euros, longDayLabel, hhmm } from "../time";
import type { OutMessage } from "../whatsapp/types";

export function appUrl() {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

export function icsUrl(a: Pick<Appointment, "id" | "icsToken">) {
  return `${appUrl()}/api/ics/${a.id}-${a.icsToken}.ics`;
}

export function mapsLink(b: Business) {
  if (b.mapsUrl) return b.mapsUrl;
  return b.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.name}, ${b.address}`)}` : "";
}

type Detail = { appt: Appointment; customer: Customer; service: Service; staff: Staff };

export function appointmentSummary(b: Business, d: Pick<Detail, "appt" | "service" | "staff">) {
  const day = longDayLabel(d.appt.startAt, b.timezone);
  return `${d.service.name} con ${d.staff.name}\n${day.charAt(0).toUpperCase() + day.slice(1)} a las ${hhmm(d.appt.startAt, b.timezone)}`;
}

/** Mensaje de cita confirmada con dirección, Google Maps y archivo .ics. */
export function bookingConfirmedMessages(b: Business, d: Detail): OutMessage[] {
  const maps = mapsLink(b);
  const lines = [
    "✅ ¡Cita confirmada!",
    "",
    appointmentSummary(b, d),
    d.service.priceCents ? `Precio: ${euros(d.service.priceCents)}` : "",
    "",
    b.address ? `📍 ${b.name}, ${b.address}` : `📍 ${b.name}`,
    maps ? maps : "",
    "",
    "Te mandaremos un recordatorio antes de la cita. Si necesitas cambiarla, escribe «mis citas».",
  ].filter((l, i, arr) => l !== "" || (arr[i - 1] ?? "") !== "");
  return [
    { kind: "text", body: lines.join("\n").trim() },
    { kind: "document", link: icsUrl(d.appt), filename: "cita.ics", caption: "Añádela a tu calendario 📅" },
  ];
}

export const PRIVACY_TEXT =
  "Antes de terminar: guardaremos tu nombre, tu teléfono y tus citas solo para gestionar tus reservas y enviarte recordatorios por WhatsApp. Puedes pedir que borremos tus datos cuando quieras.";
