"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BusinessSettings } from "@/lib/db/schema";
import { WEEKDAYS } from "@/lib/labels";
import {
  saveService, saveStaff, saveWhatsApp, sendTemplatesToMeta, testMetaConnection, updateBusinessInfo, updateSettings, deleteTimeOff,
  type ActionResult,
} from "../actions";

function useAction() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<ActionResult>) => start(async () => {
    const r = await fn();
    setMsg({ ok: r.ok, text: r.ok ? r.message ?? "Guardado" : r.error ?? "Error" });
    if (r.ok) router.refresh();
  });
  const flash = msg ? <div className={`flash ${msg.ok ? "ok" : "err"}`} role="status">{msg.text}</div> : null;
  return { run, pending, flash };
}

export function BusinessForm({ b }: { b: { name: string; address: string; mapsUrl: string; contactPhone: string; timezone: string; welcomeText: string } }) {
  const { run, pending, flash } = useAction();
  return (
    <form className="stack" action={(fd) => run(() => updateBusinessInfo({
      name: String(fd.get("name")), address: String(fd.get("address")), mapsUrl: String(fd.get("mapsUrl")),
      contactPhone: String(fd.get("contactPhone")), timezone: String(fd.get("timezone")), welcomeText: String(fd.get("welcomeText")),
    }))}>
      {flash}
      <div className="form-grid">
        <label className="field">Nombre del negocio<input type="text" name="name" defaultValue={b.name} required /></label>
        <label className="field">Teléfono para llamadas<input type="tel" name="contactPhone" defaultValue={b.contactPhone} /></label>
        <label className="field">Dirección<input type="text" name="address" defaultValue={b.address} /></label>
        <label className="field">Enlace de Google Maps<span className="hint">Opcional; si no, lo creamos con la dirección</span><input type="url" name="mapsUrl" defaultValue={b.mapsUrl} /></label>
        <label className="field">Zona horaria
          <select name="timezone" defaultValue={b.timezone}><option>Europe/Madrid</option><option>Atlantic/Canary</option><option>Europe/Lisbon</option></select>
        </label>
      </div>
      <label className="field">Saludo del bot<span className="hint">Vacío = «¡Hola! 👋 Soy el asistente de {b.name}. ¿Qué quieres hacer?»</span><textarea name="welcomeText" defaultValue={b.welcomeText} /></label>
      <div><button className="btn" disabled={pending}>Guardar</button></div>
    </form>
  );
}

type Svc = { id: number; name: string; durationMin: number; priceCents: number; bufferMin: number; active: boolean };

export function ServicesEditor({ services }: { services: Svc[] }) {
  const { run, pending, flash } = useAction();
  const rows: (Svc | null)[] = [...services, null];
  return (
    <div className="stack">
      {flash}
      <div className="scrollx">
        <table className="list">
          <thead><tr><th>Servicio</th><th>Minutos</th><th>Precio €</th><th>Margen min</th><th>Activo</th><th /></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s?.id ?? "new"}>
                <td colSpan={6} style={{ padding: 0 }}>
                  <form className="row" style={{ padding: "8px 12px", flexWrap: "nowrap", gap: 8 }} action={(fd) => run(() => saveService({
                    id: s?.id, name: String(fd.get("name")), durationMin: Number(fd.get("d")), price: Number(String(fd.get("p")).replace(",", ".")),
                    bufferMin: Number(fd.get("b")), active: fd.get("a") === "on",
                  }))}>
                    <input aria-label="Nombre" type="text" name="name" defaultValue={s?.name ?? ""} placeholder={s ? "" : "Nuevo servicio"} style={{ minWidth: 160 }} />
                    <input aria-label="Duración en minutos" type="number" name="d" defaultValue={s?.durationMin ?? 30} min={5} step={5} style={{ width: 80 }} />
                    <input aria-label="Precio en euros" type="text" inputMode="decimal" name="p" defaultValue={s ? (s.priceCents / 100).toString().replace(".", ",") : ""} style={{ width: 80 }} />
                    <input aria-label="Margen entre citas en minutos" type="number" name="b" defaultValue={s?.bufferMin ?? 0} min={0} step={5} style={{ width: 70 }} />
                    <input aria-label="Activo" type="checkbox" name="a" defaultChecked={s?.active ?? true} />
                    <button className={`btn small ${s ? "ghost" : ""}`} disabled={pending}>{s ? "Guardar" : "Añadir"}</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ margin: 0 }}>El margen es el tiempo que se deja libre después del servicio (limpieza, preparar el tinte…).</p>
    </div>
  );
}

type Hours = { weekday: number; start: string; end: string };
type StaffRow = { id?: number; name: string; color: string; serviceIds: number[]; active: boolean; hours: Hours[] };

export function StaffEditor({ member, services }: { member: StaffRow | null; services: { id: number; name: string }[] }) {
  const { run, pending, flash } = useAction();
  const init: Hours[] = member?.hours.length ? member.hours : [1, 2, 3, 4, 5].flatMap((wd) => [{ weekday: wd, start: "09:00", end: "14:00" }, { weekday: wd, start: "16:00", end: "20:00" }]);
  const [hours, setHours] = useState<Hours[]>(init);
  const [svcIds, setSvcIds] = useState<number[]>(member?.serviceIds.length ? member.serviceIds : services.map((s) => s.id));
  const upd = (i: number, k: "start" | "end", v: string) => setHours(hours.map((h, j) => (j === i ? { ...h, [k]: v } : h)));
  return (
    <form className="card stack" action={(fd) => run(() => saveStaff({
      id: member?.id, name: String(fd.get("name")), color: String(fd.get("color")), active: fd.get("active") === "on", serviceIds: svcIds, hours,
    }))}>
      {flash}
      <div className="row">
        <label className="field" style={{ flex: 1 }}>{member ? "Nombre" : "Añadir profesional"}<input type="text" name="name" defaultValue={member?.name ?? ""} required placeholder="Nombre" /></label>
        <label className="field">Color<input type="color" name="color" defaultValue={member?.color ?? "#0E5A5F"} style={{ width: 56, height: 40, padding: 2, border: "1px solid var(--line)", borderRadius: 8 }} /></label>
        <label className="check" style={{ marginTop: 18 }}><input type="checkbox" name="active" defaultChecked={member?.active ?? true} /> Activo</label>
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="small" style={{ fontWeight: 600, marginBottom: 6 }}>Servicios que hace</legend>
        <div className="row">{services.map((s) => (
          <label key={s.id} className="check"><input type="checkbox" checked={svcIds.includes(s.id)} onChange={(e) => setSvcIds(e.target.checked ? [...svcIds, s.id] : svcIds.filter((x) => x !== s.id))} />{s.name}</label>
        ))}</div>
      </fieldset>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="small" style={{ fontWeight: 600, marginBottom: 6 }}>Horario semanal</legend>
        <div className="stack" style={{ gap: 6 }}>
          {WEEKDAYS.map((name, idx) => {
            const wd = idx + 1;
            const list = hours.map((h, i) => ({ h, i })).filter((x) => x.h.weekday === wd);
            return (
              <div key={wd} className="row" style={{ gap: 6 }}>
                <span style={{ width: 86 }} className="small">{name}</span>
                {list.length ? list.map(({ h, i }) => (
                  <span key={i} className="row" style={{ gap: 4 }}>
                    <input aria-label={`${name} desde`} type="time" value={h.start} onChange={(e) => upd(i, "start", e.target.value)} style={{ width: 124 }} />–
                    <input aria-label={`${name} hasta`} type="time" value={h.end} onChange={(e) => upd(i, "end", e.target.value)} style={{ width: 124 }} />
                    <button type="button" className="btn ghost small" onClick={() => setHours(hours.filter((_, j) => j !== i))} aria-label={`Quitar tramo del ${name}`}>✕</button>
                  </span>
                )) : <span className="small muted">Cerrado</span>}
                {list.length < 3 ? <button type="button" className="linkbtn small" onClick={() => setHours([...hours, { weekday: wd, start: list.length ? "16:00" : "09:00", end: list.length ? "20:00" : "14:00" }])}>+ tramo</button> : null}
              </div>
            );
          })}
        </div>
      </fieldset>
      <div><button className="btn" disabled={pending}>{member ? "Guardar" : "Añadir"}</button></div>
    </form>
  );
}

export function RulesForm({ s }: { s: BusinessSettings }) {
  const { run, pending, flash } = useAction();
  const [v, setV] = useState(s);
  const toggle = (k: keyof BusinessSettings, name: string, desc: string) => (
    <div className="setting">
      <div><div className="name">{name}</div><div className="desc">{desc}</div></div>
      <label className="toggle"><input type="checkbox" checked={!!v[k]} onChange={(e) => setV({ ...v, [k]: e.target.checked })} aria-label={name} /><span /></label>
    </div>
  );
  const num = (k: keyof BusinessSettings, name: string, desc: string, unit: string, min = 0, max = 999) => (
    <div className="setting">
      <div><div className="name">{name}</div><div className="desc">{desc}</div></div>
      <label className="row" style={{ gap: 6 }}><input type="number" min={min} max={max} value={Number(v[k])} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} aria-label={name} /><span className="small muted">{unit}</span></label>
    </div>
  );
  return (
    <div className="stack">
      {flash}
      <div className="card" style={{ padding: "4px 18px" }}>
        {toggle("reminderFirstEnabled", "Primer aviso", "Plantilla con Confirmo, Cambiar hora y Cancelar. No se envía si la cita se reservó con menos antelación.")}
        {num("reminderFirstHours", "…horas antes", "Por defecto 24 h", "h", 1, 168)}
        {toggle("reminderSecondEnabled", "Segundo aviso", "Solo si aún no ha confirmado. Texto más corto, mismos botones.")}
        {num("reminderSecondHours", "…horas antes", "Por defecto 2 h", "h", 1, 24)}
        {num("riskMinutes", "Marcar «riesgo»", "Sin confirmar a esta distancia de la cita: sale en rojo en Hoy. El sistema nunca cancela solo.", "min", 0, 600)}
        {num("quietStart", "Horario de envío: desde", "Los avisos que caen fuera se adelantan", "h", 0, 23)}
        {num("quietEnd", "Horario de envío: hasta", "", "h", 1, 24)}
        {num("quietFallbackHour", "Si toca fuera de horario, enviar a las", "Del día anterior si es de madrugada", "h", 0, 23)}
      </div>
      <div className="card" style={{ padding: "4px 18px" }}>
        {num("cancelLimitHours", "Cancelar o cambiar hasta", "Después, el bot pide que llamen al negocio", "h antes", 0, 72)}
        {num("minNoticeMinutes", "Antelación mínima para reservar", "", "min", 0, 2880)}
        {num("maxDaysAhead", "Reservar como máximo con", "", "días", 1, 365)}
        {num("slotStepMinutes", "Horas de inicio cada", "Por ejemplo 15: 10:00, 10:15, 10:30…", "min", 5, 60)}
        {num("noShowFlagThreshold", "Marcar cliente tras", "Podrás bloquear su reserva por WhatsApp", "no-shows", 1, 10)}
        {num("humanPauseHours", "Pausa del bot al pedir hablar con el negocio", "", "h", 1, 72)}
      </div>
      <div className="card" style={{ padding: "4px 18px" }}>
        {toggle("waitlistEnabled", "Lista de espera automática", "Ofrece por orden los huecos que deja una cancelación")}
        {num("waitlistOfferMinutes", "La oferta caduca en", "", "min", 1, 120)}
        {num("waitlistOfferMinutesUrgent", "…si el hueco es en menos de 3 h", "", "min", 1, 60)}
        {num("waitlistReleaseMinutes", "Si nadie acepta, liberar el hueco tras", "", "min", 5, 600)}
      </div>
      <div><button className="btn" disabled={pending} onClick={() => run(() => updateSettings(v))}>Guardar reglas</button></div>
    </div>
  );
}

export function WhatsAppForm({ w, mode, webhookUrl, envMode }: { w: { displayPhone: string; phoneNumberId: string; wabaId: string; hasToken: boolean }; mode: string; webhookUrl: string; envMode: string }) {
  const { run, pending, flash } = useAction();
  return (
    <div className="stack">
      {flash}
      <div className={`flash ${mode === "meta" ? "ok" : "err"}`}>
        {mode === "meta" ? "Conectado a la WhatsApp Cloud API de Meta: los mensajes salen de verdad." : envMode !== "meta"
          ? "Modo simulado (WHATSAPP_MODE no es «meta»). Rellena tus credenciales y pon WHATSAPP_MODE=meta en el servidor para enviar de verdad."
          : "Faltan credenciales: rellena el Phone Number ID y el token."}
      </div>
      <form className="stack" action={(fd) => run(() => saveWhatsApp({
        displayPhone: String(fd.get("displayPhone")), phoneNumberId: String(fd.get("phoneNumberId")), wabaId: String(fd.get("wabaId")), accessToken: String(fd.get("accessToken")),
      }))}>
        <div className="form-grid">
          <label className="field">Número de WhatsApp<span className="hint">El que ven tus clientes</span><input type="tel" name="displayPhone" defaultValue={w.displayPhone} placeholder="+34 600 000 000" /></label>
          <label className="field">Phone Number ID<span className="hint">Meta › WhatsApp › Configuración de la API</span><input type="text" name="phoneNumberId" defaultValue={w.phoneNumberId} /></label>
          <label className="field">WABA ID<span className="hint">ID de la cuenta de WhatsApp Business</span><input type="text" name="wabaId" defaultValue={w.wabaId} /></label>
          <label className="field">Token de acceso<span className="hint">{w.hasToken ? "Guardado. Escribe uno nuevo para cambiarlo." : "Token permanente de usuario del sistema"}</span><input type="password" name="accessToken" autoComplete="off" placeholder={w.hasToken ? "••••••••" : ""} /></label>
        </div>
        <div className="row"><button className="btn" disabled={pending}>Guardar conexión</button>
          <button type="button" className="btn ghost" disabled={pending} onClick={() => run(testMetaConnection)}>Probar conexión</button>
          <button type="button" className="btn ghost" disabled={pending} onClick={() => run(sendTemplatesToMeta)}>Enviar plantillas a Meta</button>
          <a className="btn ghost" href="/simulador">Probar bot</a></div>
      </form>
      <div className="small muted">
        URL del webhook para Meta: <code>{webhookUrl}</code> · Token de verificación: el valor de <code>WHATSAPP_VERIFY_TOKEN</code>. Suscribe el campo <code>messages</code>.
      </div>
    </div>
  );
}

export function TimeOffList({ items }: { items: { id: number; label: string }[] }) {
  const { run, pending, flash } = useAction();
  if (!items.length) return <p className="muted small">No hay bloqueos ni vacaciones programadas.</p>;
  return (
    <div className="stack">
      {flash}
      <ul className="lines">{items.map((i) => (
        <li key={i.id}><span style={{ flex: 1 }}>{i.label}</span><button className="btn ghost small" disabled={pending} onClick={() => run(() => deleteTimeOff(i.id))}>Quitar</button></li>
      ))}</ul>
    </div>
  );
}
