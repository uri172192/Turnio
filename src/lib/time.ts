import { DateTime, Settings } from "luxon";

Settings.defaultLocale = "es";

/** Reloj de la app. En pruebas se puede fijar con setNow(). */
let fixedNow: Date | null = null;
export function now(): Date {
  return fixedNow ? new Date(fixedNow) : new Date();
}
export function setNow(d: Date | null) {
  fixedNow = d;
}

export function local(d: Date, tz: string) {
  return DateTime.fromJSDate(d, { zone: tz }).setLocale("es");
}

/** Fecha local "YYYY-MM-DD" de un instante. */
export function isoDate(d: Date, tz: string) {
  return local(d, tz).toISODate()!;
}

/** Instante (Date) para una fecha local y "HH:mm" en la zona del negocio. */
export function atLocal(dateIso: string, hhmm: string, tz: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  return DateTime.fromISO(dateIso, { zone: tz }).set({ hour: h, minute: m, second: 0, millisecond: 0 }).toJSDate();
}

export function startOfLocalDay(dateIso: string, tz: string): Date {
  return DateTime.fromISO(dateIso, { zone: tz }).startOf("day").toJSDate();
}

export function addDaysIso(dateIso: string, days: number) {
  return DateTime.fromISO(dateIso).plus({ days }).toISODate()!;
}

export function weekdayOf(dateIso: string) {
  return DateTime.fromISO(dateIso).weekday; // 1 = lunes
}

export function hhmm(d: Date, tz: string) {
  return local(d, tz).toFormat("HH:mm");
}

/** «jueves 17» */
export function dayLabel(d: Date | string, tz: string) {
  const dt = typeof d === "string" ? DateTime.fromISO(d, { zone: tz }) : local(d, tz);
  return dt.setLocale("es").toFormat("cccc d");
}

/** «Jue 17 dic» (máx. 24 caracteres para filas de WhatsApp) */
export function shortDayLabel(dateIso: string) {
  const s = DateTime.fromISO(dateIso).setLocale("es").toFormat("ccc d LLL").replace(/\./g, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** «jueves 17 de diciembre» */
export function longDayLabel(d: Date | string, tz: string) {
  const dt = typeof d === "string" ? DateTime.fromISO(d, { zone: tz }) : local(d, tz);
  return dt.setLocale("es").toFormat("cccc d 'de' LLLL");
}

export function relativeDayWord(d: Date, tz: string, ref: Date = now()) {
  const a = local(d, tz).startOf("day");
  const b = local(ref, tz).startOf("day");
  const diff = Math.round(a.diff(b, "days").days);
  if (diff === 0) return "hoy";
  if (diff === 1) return "mañana";
  return "el";
}

/** «mañana, jueves 17, a las 17:30» / «hoy a las 12:30» / «el viernes 18 a las 10:00» */
export function whenPhrase(d: Date, tz: string, ref: Date = now()) {
  const w = relativeDayWord(d, tz, ref);
  const t = hhmm(d, tz);
  if (w === "hoy") return `hoy a las ${t}`;
  if (w === "mañana") return `mañana, ${dayLabel(d, tz)}, a las ${t}`;
  return `el ${dayLabel(d, tz)} a las ${t}`;
}

export function minutesOfDay(hhmmStr: string) {
  const [h, m] = hhmmStr.split(":").map(Number);
  return h * 60 + m;
}

export function euros(cents: number) {
  const v = cents / 100;
  return (Number.isInteger(v) ? v.toFixed(0) : v.toFixed(2).replace(".", ",")) + " €";
}
