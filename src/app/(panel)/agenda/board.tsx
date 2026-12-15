"use client";
import Link from "next/link";
import { useRef, useState, useTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import { cancelByBusiness, deleteTimeOff, getSlots, moveAppointment, moveAppointmentLocal, setAppointmentStatus } from "../actions";
import { STATUS_LABEL } from "@/lib/labels";

export type Block = {
  kind: "appt" | "off"; id: number; staffId: number; start: number; end: number; title: string; sub: string;
  status?: string; customerId?: number; serviceId?: number; movable?: boolean;
};

const PX = 1.2; // píxeles por minuto
const SNAP = 15;
const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const cls: Record<string, string> = { confirmed: "c", pending: "p", risk: "r", attended: "d", no_show: "n" };

export function AgendaBoard({ date, from, to, staff, working, blocks, nowMin, services }: {
  date: string; from: number; to: number; staff: { id: number; name: string; color: string }[];
  working: { staffId: number; ranges: [number, number][] }[]; blocks: Block[]; nowMin: number | null; services: { id: number; durationMin: number }[];
}) {
  const router = useRouter();
  const [drag, setDrag] = useState<Block | null>(null);
  const [hover, setHover] = useState<{ staffId: number; min: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sel, setSel] = useState<Block | null>(null);
  const [pending, start] = useTransition();
  const height = (to - from) * PX;
  const hoursList = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);

  function minFromEvent(e: React.DragEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const m = from + (e.clientY - rect.top) / PX;
    return Math.max(from, Math.min(to - SNAP, Math.round(m / SNAP) * SNAP));
  }

  function drop(staffId: number, min: number) {
    const b = drag;
    setDrag(null);
    setHover(null);
    if (!b) return;
    start(async () => {
      const r = await moveAppointmentLocal(b.id, staffId, date, fmt(min));
      setMsg({ ok: r.ok, text: r.ok ? r.message ?? "Cita movida" : r.error ?? "No se pudo mover" });
      router.refresh();
    });
  }

  const dur = (b: Block) => b.end - b.start;

  return (
    <>
      {msg ? <div className={`flash ${msg.ok ? "ok" : "err"}`} role="status">{msg.text}</div> : null}
      <div className="cal" style={{ gridTemplateColumns: `52px repeat(${staff.length}, minmax(150px, 1fr))`, opacity: pending ? 0.7 : 1 }}>
        <div className="cal-colhead" />
        {staff.map((s) => <div key={s.id} className="cal-colhead"><span className="sw" style={{ background: s.color }} />{s.name}</div>)}
        <div className="cal-hours" style={{ height }}>
          {hoursList.map((h) => <span key={h} style={{ top: (h - from) * PX }}>{fmt(h)}</span>)}
        </div>
        {staff.map((s) => {
          const ranges = working.find((w) => w.staffId === s.id)?.ranges ?? [];
          const offSegs: [number, number][] = [];
          let cur = from;
          for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) { if (a > cur) offSegs.push([cur, a]); cur = Math.max(cur, b); }
          if (cur < to) offSegs.push([cur, to]);
          return (
            <div key={s.id} className="cal-col" style={{ height }}
              onDragOver={(e) => { if (!drag) return; e.preventDefault(); setHover({ staffId: s.id, min: minFromEvent(e) }); }}
              onDragLeave={() => setHover(null)}
              onDrop={(e) => { e.preventDefault(); drop(s.id, minFromEvent(e)); }}>
              {hoursList.map((h) => <div key={h} className="cal-slot hour" style={{ top: (h - from) * PX }} />)}
              {offSegs.map(([a, b]) => <div key={a} className="cal-slot off" style={{ top: (a - from) * PX, height: (b - a) * PX }} />)}
              {hover && hover.staffId === s.id && drag ? (
                <div className="cal-slot drop" style={{ top: (hover.min - from) * PX, height: dur(drag) * PX }}><span className="small" style={{ padding: 4 }}>{fmt(hover.min)}</span></div>
              ) : null}
              {blocks.filter((b) => b.staffId === s.id).map((b) => (
                <button key={b.kind + b.id} type="button"
                  className={`cal-block ${b.kind === "off" ? "x" : cls[b.status ?? "pending"] ?? "p"} ${drag?.id === b.id && drag.kind === b.kind ? "dragging" : ""}`}
                  style={{ top: (b.start - from) * PX + 1, height: Math.max(18, dur(b) * PX - 3), border: 0, textAlign: "left", font: "inherit" }}
                  draggable={!!b.movable}
                  onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(b.id)); setDrag(b); }}
                  onDragEnd={() => { setDrag(null); setHover(null); }}
                  onClick={() => setSel(b)}
                  aria-label={`${fmt(b.start)} ${b.title}, ${b.sub}${b.status ? ", " + STATUS_LABEL[b.status] : ""}`}>
                  <b>{fmt(b.start)} {b.title}</b>{dur(b) >= 40 ? <span>{b.sub}</span> : null}
                </button>
              ))}
              {nowMin !== null && nowMin >= from && nowMin <= to ? <div className="cal-now" style={{ top: (nowMin - from) * PX }} /> : null}
            </div>
          );
        })}
      </div>
      {sel ? <BlockDialog block={sel} date={date} staff={staff} services={services} onClose={() => { setSel(null); router.refresh(); }} /> : null}
    </>
  );
}

function BlockDialog({ block, date, staff, onClose }: { block: Block; date: string; staff: { id: number; name: string }[]; services: { id: number; durationMin: number }[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"view" | "move">("view");
  const [d, setD] = useState(date);
  const [who, setWho] = useState<number | "any">(block.staffId);
  const [slots, setSlots] = useState<{ iso: string; label: string; staffId: number; staffName: string }[]>([]);
  const [notify, setNotify] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => {
    if (mode !== "move" || !block.serviceId) return;
    getSlots(block.serviceId, who, d, block.id).then(setSlots);
  }, [mode, d, who, block]);
  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>, close = true) => start(async () => {
    const r = await fn();
    setMsg({ ok: r.ok, text: r.ok ? r.message ?? "Hecho" : r.error ?? "Error" });
    if (r.ok && close) setTimeout(() => ref.current?.close(), 600);
  });
  const active = ["pending", "confirmed", "risk"].includes(block.status ?? "");
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="bd-title">
      <div className="dh"><h2 id="bd-title">{fmt(block.start)} · {block.title}</h2><button type="button" className="btn ghost small" onClick={() => ref.current?.close()} aria-label="Cerrar">✕</button></div>
      <div className="db">
        {msg ? <div className={`flash ${msg.ok ? "ok" : "err"}`} role="status">{msg.text}</div> : null}
        {block.kind === "off" ? (
          <>
            <p style={{ margin: 0 }}>{block.title}{block.sub ? ` · ${block.sub}` : ""}<br /><span className="muted small">{fmt(block.start)}–{fmt(block.end)}</span></p>
            <button className="btn danger" disabled={pending} onClick={() => run(() => deleteTimeOff(block.id))}>Quitar bloqueo</button>
          </>
        ) : mode === "view" ? (
          <>
            <p style={{ margin: 0 }}>{block.sub} · {fmt(block.start)}–{fmt(block.end)}<br /><span className={`pill st-${block.status}`}>{STATUS_LABEL[block.status ?? "pending"]}</span></p>
            <div className="row">
              {block.movable ? <button className="btn" onClick={() => setMode("move")}>Mover</button> : null}
              {active || block.status === "no_show" ? <button className="btn ghost" disabled={pending} onClick={() => run(() => setAppointmentStatus(block.id, "attended"))}>Atendida</button> : null}
              {active || block.status === "attended" ? <button className="btn dark" disabled={pending} onClick={() => run(() => setAppointmentStatus(block.id, "no_show"))}>No vino</button> : null}
              {block.movable ? <button className="btn danger" disabled={pending} onClick={() => { if (confirm("¿Cancelar la cita? Avisaremos al cliente y el hueco irá a la lista de espera.")) run(() => cancelByBusiness(block.id, true)); }}>Cancelar</button> : null}
            </div>
            <div className="row small"><Link href={`/conversaciones/${block.customerId}`}>Abrir chat</Link><Link href={`/clientes/${block.customerId}`}>Ver ficha</Link></div>
          </>
        ) : (
          <>
            <div className="grid cols-2">
              <label className="field">Día<input type="date" value={d} onChange={(e) => setD(e.target.value)} /></label>
              <label className="field">Profesional
                <select value={String(who)} onChange={(e) => setWho(e.target.value === "any" ? "any" : Number(e.target.value))}>
                  <option value="any">Cualquiera</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            </div>
            {slots.length ? (
              <div className="slotpick" role="group" aria-label="Horas libres">
                {slots.map((s) => <button type="button" key={s.iso + s.staffId} disabled={pending} onClick={() => run(() => moveAppointment(block.id, s.staffId, s.iso, notify))}>{s.label}{who === "any" ? ` · ${s.staffName}` : ""}</button>)}
              </div>
            ) : <p className="small muted" style={{ margin: 0 }}>No hay horas libres ese día.</p>}
            <label className="check"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Avisar al cliente por WhatsApp</label>
          </>
        )}
      </div>
    </dialog>
  );
}
