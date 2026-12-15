import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { computeReminderSchedule } from "@/lib/reminders";
import { defaultSettings } from "@/lib/db/schema";

const tz = "Europe/Madrid";
const L = (s: string) => DateTime.fromISO(s, { zone: tz }).toJSDate();
const fmt = (d: Date) => DateTime.fromJSDate(d, { zone: tz }).toFormat("yyyy-MM-dd HH:mm");

describe("reglas de recordatorios", () => {
  it("24 h y 2 h antes en horario normal", () => {
    const r = computeReminderSchedule(L("2026-12-17T17:30"), L("2026-12-10T10:00"), tz, defaultSettings);
    expect(r.map((x) => [x.kind, fmt(x.at)])).toEqual([["first", "2026-12-16 17:30"], ["second", "2026-12-17 15:30"]]);
  });
  it("no envía el de 24 h si se reservó con menos de 24 h", () => {
    const r = computeReminderSchedule(L("2026-12-17T17:30"), L("2026-12-17T09:00"), tz, defaultSettings);
    expect(r.map((x) => x.kind)).toEqual(["second"]);
  });
  it("fuera del horario 9–21 se adelanta a las 20:00 del día anterior", () => {
    const r = computeReminderSchedule(L("2026-12-17T09:30"), L("2026-12-10T10:00"), tz, defaultSettings);
    // 24 h antes = 16 a las 9:30 (dentro); 2 h antes = 7:30 → 16 a las 20:00
    expect(r.map((x) => [x.kind, fmt(x.at)])).toEqual([["first", "2026-12-16 09:30"], ["second", "2026-12-16 20:00"]]);
    const r2 = computeReminderSchedule(L("2026-12-17T08:00"), L("2026-12-10T10:00"), tz, defaultSettings);
    expect(fmt(r2[0].at)).toBe("2026-12-15 20:00");
  });
  it("después de las 21:00 se adelanta a las 20:00 del mismo día", () => {
    const r = computeReminderSchedule(L("2026-12-17T22:00"), L("2026-12-10T10:00"), tz, defaultSettings);
    expect(fmt(r[0].at)).toBe("2026-12-16 20:00");
  });
  it("respeta los ajustes desactivados", () => {
    const r = computeReminderSchedule(L("2026-12-17T17:30"), L("2026-12-10T10:00"), tz, { ...defaultSettings, reminderSecondEnabled: false });
    expect(r.map((x) => x.kind)).toEqual(["first"]);
  });
});
