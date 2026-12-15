import { DateTime } from "luxon";
import { getAppointmentDetail } from "@/lib/appointments";
import { getBusiness } from "@/lib/business";

const esc = (s: string) => s.replace(/[\;,]/g, (m) => "\\" + m).replace(/\n/g, "\\n");
const utc = (d: Date) => DateTime.fromJSDate(d).toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'");

/** Archivo .ics de una cita: /api/ics/<id>-<token>.ics */
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const m = /^(\d+)-([a-f0-9]+)\.ics$/.exec((await params).file);
  if (!m) return new Response("Not found", { status: 404 });
  const d = await getAppointmentDetail(Number(m[1]));
  if (!d || d.appt.icsToken !== m[2]) return new Response("Not found", { status: 404 });
  const b = await getBusiness(d.appt.businessId);
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Turnio//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:cita-${d.appt.id}@turnio`,
    `DTSTAMP:${utc(new Date())}`,
    `DTSTART:${utc(d.appt.startAt)}`,
    `DTEND:${utc(d.appt.endAt)}`,
    `SUMMARY:${esc(`${d.service.name} · ${b.name}`)}`,
    `DESCRIPTION:${esc(`Con ${d.staff.name}. Para cambiarla escribe «mis citas» por WhatsApp.`)}`,
    b.address ? `LOCATION:${esc(`${b.name}, ${b.address}`)}` : "",
    d.appt.status === "cancelled" ? "STATUS:CANCELLED" : "STATUS:CONFIRMED",
    "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:Recordatorio de cita", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].filter(Boolean).join("\r\n");
  return new Response(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="cita.ics"' } });
}
