"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addTimeOff } from "../actions";

export function BlockTimeButton({ staff, defaultDate, label = "Bloquear horas", className = "btn ghost" }: { staff: { id: number; name: string }[]; defaultDate: string; label?: string; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  function submit(fd: FormData) {
    const sid = String(fd.get("staffId"));
    start(async () => {
      const r = await addTimeOff({
        staffId: sid === "all" ? null : Number(sid),
        fromDate: String(fd.get("fromDate")), fromTime: String(fd.get("fromTime") || "00:00"),
        toDate: String(fd.get("toDate") || fd.get("fromDate")), toTime: String(fd.get("toTime") || "23:59"),
        reason: String(fd.get("reason") ?? ""),
      });
      setMsg({ ok: r.ok, text: r.ok ? r.message ?? "Hecho" : r.error ?? "Error" });
      if (r.ok) { router.refresh(); setTimeout(() => { ref.current?.close(); setMsg(null); }, 800); }
    });
  }
  return (
    <>
      <button type="button" className={className} onClick={() => ref.current?.showModal()}>{label}</button>
      <dialog ref={ref} aria-labelledby="bt-title">
        <form action={submit}>
          <div className="dh"><h2 id="bt-title">Bloquear horas o vacaciones</h2><button type="button" className="btn ghost small" onClick={() => ref.current?.close()} aria-label="Cerrar">✕</button></div>
          <div className="db">
            {msg ? <div className={`flash ${msg.ok ? "ok" : "err"}`} role="status">{msg.text}</div> : null}
            <label className="field">Quién
              <select name="staffId" defaultValue="all"><option value="all">Todo el negocio (cerrado)</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            </label>
            <div className="grid cols-2">
              <label className="field">Desde el día<input type="date" name="fromDate" defaultValue={defaultDate} required /></label>
              <label className="field">a las<input type="time" name="fromTime" defaultValue="00:00" /></label>
              <label className="field">Hasta el día<input type="date" name="toDate" defaultValue={defaultDate} /></label>
              <label className="field">a las<input type="time" name="toTime" defaultValue="23:59" /></label>
            </div>
            <label className="field">Motivo<span className="hint">Lo ves tú, no el cliente</span><input type="text" name="reason" placeholder="Vacaciones, comida, formación…" /></label>
          </div>
          <div className="df"><button type="button" className="btn ghost" onClick={() => ref.current?.close()}>Cancelar</button><button className="btn" disabled={pending}>Guardar bloqueo</button></div>
        </form>
      </dialog>
    </>
  );
}
