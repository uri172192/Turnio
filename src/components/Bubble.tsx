"use client";
import { useState } from "react";

export type Msg = { id: number; direction: "in" | "out"; author: string; kind: string; body: string; payload: Record<string, unknown>; time: string; status: string };

type Btn = { id: string; title: string };
type Section = { title: string; rows: { id: string; title: string; description?: string }[] };

/**
 * Burbuja de WhatsApp. perspective="customer" la pinta como la ve el cliente (simulador);
 * "business" como la ve el negocio (conversaciones). onPick hace los botones pulsables.
 */
export function Bubble({ m, perspective, onPick, live }: { m: Msg; perspective: "customer" | "business"; onPick?: (id: string, title: string) => void; live?: boolean }) {
  const [openList, setOpenList] = useState(false);
  const mine = perspective === "customer" ? m.direction === "in" : m.direction === "out";
  const cls = perspective === "customer" ? (mine ? "cust" : "botside") : m.direction === "in" ? "in" : m.author === "business" ? "biz" : "out";
  const p = m.payload as { buttons?: Btn[]; sections?: Section[]; button?: string; link?: string; filename?: string; name?: string };
  const can = !!onPick && !!live;
  return (
    <div className={`bubble ${cls}`}>
      {m.kind === "template" ? <div className="tpl">Plantilla · {p.name}</div> : null}
      {perspective === "business" && m.direction === "out" ? <div className="tpl">{m.author === "business" ? "Tú" : m.author === "system" ? "Automático" : "Bot"}</div> : null}
      {m.kind === "document" ? (
        <a href={p.link} target="_blank" rel="noreferrer">📄 {p.filename}</a>
      ) : null}
      <div>{m.kind === "document" ? (m.body !== p.filename ? m.body : "") : m.body}</div>
      {(m.kind === "buttons" || m.kind === "template") && p.buttons?.length ? (
        <div className="wa-btns">
          {p.buttons.map((b) => <button key={b.id} type="button" disabled={!can} onClick={() => onPick?.(b.id, b.title)}>{b.title}</button>)}
        </div>
      ) : null}
      {m.kind === "list" && p.sections ? (
        <>
          <div className="wa-btns"><button type="button" onClick={() => setOpenList((v) => !v)} aria-expanded={openList}>☰ {p.button}</button></div>
          {openList ? (
            <div className="wa-list">
              {p.sections.map((s) => (
                <div key={s.title}>
                  <div className="sec">{s.title}</div>
                  {s.rows.map((r) => (
                    <button key={r.id} type="button" disabled={!can} onClick={() => { setOpenList(false); onPick?.(r.id, r.title); }}>
                      {r.title}{r.description ? <small>{r.description}</small> : null}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </>
      ) : null}
      <div className="meta">{m.time}{m.status === "failed" ? " · ⚠ no enviado" : ""}</div>
    </div>
  );
}
