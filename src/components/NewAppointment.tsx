"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { createManualAppointment, getSlots } from "@/app/(panel)/actions";

type Opt = { id: number; name: string };
type Slot = { iso: string; label: string; staffId: number; staffName: string };

export function NewAppointmentButton({ services, staff, defaultDate, label = "+ Nueva cita", className = "btn" }: {
  services: (Opt & { durationMin: number })[]; staff: (Opt & { serviceIds: number[] })[]; defaultDate: string; label?: string; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [serviceId, setServiceId] = useState(services[0]?.id ?? 0);
  const [staffId, setStaffId] = useState<number | "any">("any");
  const [date, setDate] = useState(defaultDate);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [pick, setPick] = useState<Slot | null>(null);
  const [force, setForce] = useState(false);
  const [time, setTime] = useState("10:00");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open || !serviceId) return;
    setPick(null);
    getSlots(serviceId, staffId, date).then(setSlots);
  }, [open, serviceId, staffId, date]);

  const able = staff.filter((s) => s.serviceIds.length === 0 || s.serviceIds.includes(serviceId));

  function submit(fd: FormData) {
    setMsg(null);
    const phone = String(fd.get("phone") ?? "");
    const name = String(fd.get("name") ?? "");
    start(async () => {
      const r = force
        ? await createManualAppointment({ phone, name, serviceId, staffId: staffId === "any" ? able[0]?.id : staffId, date, time, force: true })
        : pick
          ? await createManualAppointment({ phone, name, serviceId, staffId: pick.staffId, startIso: pick.iso })
          : { ok: false, error: "Elige una hora." };
      setMsg({ ok: r.ok, text: r.ok ? r.message ?? "Hecho" : r.error ?? "Error" });
      if (r.ok) setTimeout(() => { ref.current?.close(); setOpen(false); setMsg(null); }, 900);
    });
  }

  return (
    <>
      <button type="button" className={className} onClick={() => { setOpen(true); ref.current?.showModal(); }}>{label}</button>
      <dialog ref={ref} onClose={() => setOpen(false)} aria-labelledby="na-title">
        <form action={submit}>
          <div className="dh"><h2 id="na-title">Nueva cita</h2><button type="button" className="btn ghost small" onClick={() => ref.current?.close()} aria-label="Cerrar">✕</button></div>
          <div className="db">
            {msg ? <div className={`flash ${msg.ok ? "ok" : "err"}`} role="status">{msg.text}</div> : null}
            <div className="grid cols-2">
              <label className="field">Teléfono (WhatsApp)<input type="tel" name="phone" required placeholder="600 123 456" /></label>
              <label className="field">Nombre<input type="text" name="name" required /></label>
            </div>
            <div className="grid cols-2">
              <label className="field">Servicio
                <select value={serviceId} onChange={(e) => setServiceId(Number(e.target.value))}>
                  {services.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.durationMin} min</option>)}
                </select>
              </label>
              <label className="field">Profesional
                <select value={String(staffId)} onChange={(e) => setStaffId(e.target.value === "any" ? "any" : Number(e.target.value))}>
                  <option value="any">Me da igual</option>
                  {able.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            </div>
            <label className="field">Día<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
            {!force ? (
              <div className="stack" style={{ gap: 6 }}>
                <span className="small" style={{ fontWeight: 600 }}>Horas libres</span>
                {slots.length ? (
                  <div className="slotpick" role="group" aria-label="Horas libres">
                    {slots.map((s) => (
                      <button type="button" key={s.iso + s.staffId} aria-pressed={pick?.iso === s.iso && pick.staffId === s.staffId} onClick={() => setPick(s)}>
                        {s.label}{staffId === "any" && able.length > 1 ? ` · ${s.staffName}` : ""}
                      </button>
                    ))}
                  </div>
                ) : <p className="small muted" style={{ margin: 0 }}>No hay horas libres ese día.</p>}
              </div>
            ) : (
              <label className="field">Hora<input type="time" value={time} onChange={(e) => setTime(e.target.value)} step={300} /></label>
            )}
            <label className="check"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Poner otra hora (fuera de horario). Solo evita solaparse con otra cita.</label>
          </div>
          <div className="df"><button type="button" className="btn ghost" onClick={() => ref.current?.close()}>Cancelar</button><button className="btn" disabled={pending}>{pending ? "Guardando…" : "Crear cita"}</button></div>
        </form>
      </dialog>
    </>
  );
}
