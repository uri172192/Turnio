"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { offerSlotTo, removeWaitlistEntry, slotsForEntry } from "../actions";

export function EntryActions({ id }: { id: number }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [slots, setSlots] = useState<{ iso: string; label: string; staffId: number; staffName: string }[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="row" style={{ gap: 6 }}>
      <button className="btn ghost small" onClick={() => { setMsg(null); setSlots(null); ref.current?.showModal(); slotsForEntry(id).then(setSlots); }}>Ofrecer hueco</button>
      <button className="btn ghost small" disabled={pending} onClick={() => { if (confirm("¿Quitar de la lista de espera?")) start(async () => { await removeWaitlistEntry(id); router.refresh(); }); }} aria-label="Quitar de la lista">Quitar</button>
      <dialog ref={ref} aria-labelledby={`of-${id}`}>
        <div className="dh"><h2 id={`of-${id}`}>Ofrecer un hueco</h2><button type="button" className="btn ghost small" onClick={() => ref.current?.close()} aria-label="Cerrar">✕</button></div>
        <div className="db">
          {msg ? <div className={`flash ${msg.ok ? "ok" : "err"}`} role="status">{msg.text}</div> : null}
          <p className="small muted" style={{ margin: 0 }}>Le enviamos la oferta por WhatsApp con «Lo quiero» y «No, gracias». La hora queda reservada mientras decide.</p>
          {slots === null ? <p>Buscando horas…</p> : slots.length ? (
            <div className="slotpick">{slots.map((s) => (
              <button key={s.iso + s.staffId} type="button" disabled={pending} onClick={() => start(async () => {
                const r = await offerSlotTo(id, s.staffId, s.iso);
                setMsg({ ok: r.ok, text: r.ok ? r.message ?? "Enviada" : r.error ?? "Error" });
                if (r.ok) { router.refresh(); setTimeout(() => ref.current?.close(), 900); }
              })}>{s.label} · {s.staffName}</button>
            ))}</div>
          ) : <p className="muted">No hay horas libres ese día para ese servicio.</p>}
        </div>
      </dialog>
    </div>
  );
}
