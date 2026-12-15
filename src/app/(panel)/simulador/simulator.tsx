"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bubble, type Msg } from "@/components/Bubble";

type Rem = { id: number; kind: string; when: string; appt: string; customer: string; phone: string };

export function Simulator({ businessName, recent }: { businessName: string; recent: { name: string; phone: string }[] }) {
  const [phone, setPhone] = useState("34600123456");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [rems, setRems] = useState<Rem[]>([]);
  const [mode, setMode] = useState("simulated");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const load = useCallback(async () => {
    const r = await fetch(`/api/simulator?phone=${encodeURIComponent(phone)}`, { cache: "no-store" });
    if (!r.ok) return;
    const j = await r.json();
    setMsgs(j.messages);
    setRems(j.reminders);
    setMode(j.mode);
  }, [phone]);

  useEffect(() => { load(); const id = setInterval(load, 2500); return () => clearInterval(id); }, [load]);
  useEffect(() => { if (msgs.length !== lastCount.current && box.current) box.current.scrollTop = box.current.scrollHeight; lastCount.current = msgs.length; }, [msgs]);

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const r = await fetch("/api/simulator", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setNote(j.error ?? "Error");
      return j;
    } finally {
      setBusy(false);
      load();
    }
  }

  const lastBotId = [...msgs].reverse().find((m) => m.direction === "out")?.id;
  // Los botones de plantillas (recordatorios, ofertas) siguen activos aunque llegue otro mensaje.
  const isLive = (m: Msg) => m.id === lastBotId || m.kind === "template" || /^(¿Quieres cancelar|Tu próxima cita)/.test(m.body);

  return (
    <div className="grid cols-2" style={{ alignItems: "start" }}>
      <div className="stack">
        <div className="phone-frame">
          <div className="wa-head"><div className="av">{businessName.split(" ").map((w) => w[0]).slice(0, 2).join("")}</div><div><b>{businessName}</b><div className="small" style={{ opacity: .8 }}>Cuenta de empresa</div></div></div>
          <div className="chat" ref={box} aria-live="polite">
            {msgs.length ? msgs.map((m) => (
              <Bubble key={m.id} m={m} perspective="customer" live={isLive(m) && !busy} onPick={(id, title) => post({ replyId: id, replyTitle: title })} />
            )) : <div className="empty">Escribe «Hola» para empezar.</div>}
          </div>
          <form className="composer" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; const t = text; setText(""); post({ text: t }); }}>
            <label htmlFor="simtext" style={{ position: "absolute", left: -9999 }}>Mensaje</label>
            <input id="simtext" type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Mensaje" autoComplete="off" />
            <button className="btn" disabled={busy}>Enviar</button>
          </form>
        </div>
      </div>
      <div className="stack">
        {mode === "meta" ? <div className="flash err">Estás conectado a Meta: lo que el bot conteste aquí se enviará de verdad a ese número.</div> : null}
        {note ? <div className="flash err" role="alert">{note}</div> : null}
        <div className="card stack">
          <label className="field">Teléfono del cliente simulado<input type="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ""))} /></label>
          {recent.length ? <div className="row small">{recent.map((r) => <button key={r.phone} type="button" className="linkbtn" onClick={() => setPhone(r.phone)}>{r.name || r.phone}</button>)}</div> : null}
          <div className="row">
            <button type="button" className="btn ghost small" onClick={() => post({ text: "Hola" })} disabled={busy}>Decir «Hola»</button>
            <button type="button" className="btn ghost small" onClick={() => post({ action: "reset" })} disabled={busy}>Borrar chat</button>
          </div>
        </div>
        <div className="card stack">
          <div className="row between"><h3>Recordatorios programados</h3><button type="button" className="btn ghost small" disabled={busy} onClick={() => post({ action: "tick" })}>Ejecutar cola ahora</button></div>
          <p className="small muted" style={{ margin: 0 }}>Para probar sin esperar: «Enviar ya» manda el aviso ahora. Cambia arriba al teléfono del cliente para verlo y contestar.</p>
          {rems.length ? (
            <ul className="lines">{rems.map((r) => (
              <li key={r.id}><span style={{ flex: 1 }} className="small"><b>{r.customer}</b> · cita {r.appt}<br /><span className="muted">Aviso {r.kind === "first" ? "24 h" : "2 h"} · {r.when}</span></span>
                <button className="btn small" disabled={busy} onClick={async () => { setPhone(r.phone); await post({ action: "reminder", reminderId: r.id }); }}>Enviar ya</button></li>
            ))}</ul>
          ) : <p className="muted small">No hay recordatorios pendientes. Reserva una cita con más de 2 h de antelación.</p>}
        </div>
      </div>
    </div>
  );
}
