"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteCustomerData, updateCustomer } from "../../actions";

export function CustomerForm({ id, name, notes, blocked, consent }: { id: number; name: string; notes: string; blocked: boolean; consent: string | null }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <form className="card stack" action={(fd) => start(async () => {
      const r = await updateCustomer(id, { name: String(fd.get("name") ?? ""), notes: String(fd.get("notes") ?? ""), blocked: fd.get("blocked") === "on" });
      setMsg({ ok: r.ok, text: r.ok ? r.message ?? "Guardado" : r.error ?? "Error" });
    })}>
      {msg ? <div className={`flash ${msg.ok ? "ok" : "err"}`} role="status">{msg.text}</div> : null}
      <label className="field">Nombre<input type="text" name="name" defaultValue={name} /></label>
      <label className="field">Notas<span className="hint">Solo notas operativas (preferencias, alergias a productos). No guardes diagnósticos ni datos clínicos.</span><textarea name="notes" defaultValue={notes} /></label>
      <label className="check"><input type="checkbox" name="blocked" defaultChecked={blocked} /> Bloquear la reserva por WhatsApp (tendrá que hablar con el negocio)</label>
      <p className="small muted" style={{ margin: 0 }}>{consent ? `Aceptó la política de privacidad el ${consent}.` : "No ha aceptado aún la política de privacidad."}</p>
      <div className="row between">
        <button className="btn" disabled={pending}>Guardar</button>
        <button type="button" className="linkbtn small" style={{ color: "var(--risk)" }} onClick={() => {
          if (confirm("¿Borrar los datos personales de este cliente? Se anonimiza su historial. No se puede deshacer.")) start(async () => { await deleteCustomerData(id); router.push("/clientes"); });
        }}>Borrar datos (RGPD)</button>
      </div>
    </form>
  );
}
