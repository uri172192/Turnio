"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markHandled, replyToCustomer, returnToBot } from "../../actions";

export function ChatControls({ customerId, paused, needsHuman, windowOpen }: { customerId: number; paused: boolean; needsHuman: boolean; windowOpen: boolean }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  useEffect(() => { const el = document.getElementById("chat"); if (el) el.scrollTop = el.scrollHeight; });
  return (
    <div className="stack" style={{ marginTop: 10 }}>
      {err ? <div className="flash err" role="alert">{err}</div> : null}
      {!windowOpen ? <p className="small muted" style={{ margin: 0 }}>Han pasado más de 24 h desde su último mensaje. WhatsApp no deja enviar texto libre hasta que vuelva a escribir.</p> : null}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; start(async () => { const r = await replyToCustomer(customerId, text); if (r.ok) { setText(""); setErr(null); router.refresh(); } else setErr(r.error ?? "Error"); }); }}>
        <label className="sr-only" htmlFor="reply" style={{ position: "absolute", left: -9999 }}>Respuesta</label>
        <input id="reply" type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe tu respuesta…" disabled={!windowOpen} />
        <button className="btn" disabled={pending || !windowOpen}>Enviar</button>
      </form>
      <div className="row">
        {paused ? <button className="btn ghost" disabled={pending} onClick={() => start(async () => { await returnToBot(customerId); router.refresh(); })}>Devolver el chat al bot</button> : null}
        {needsHuman ? <button className="btn ghost" disabled={pending} onClick={() => start(async () => { await markHandled(customerId); router.refresh(); })}>Marcar como atendido</button> : null}
      </div>
    </div>
  );
}
