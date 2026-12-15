"use client";
import { useState, useTransition } from "react";
import { SECTORS, type SectorKey } from "@/lib/sectors";
import { WEEKDAYS } from "@/lib/labels";
import { completeOnboarding } from "./actions";

type Svc = { name: string; durationMin: number; price: number };
type Day = { open: boolean; ranges: { start: string; end: string }[] };

const defaultWeek = (): Day[] => WEEKDAYS.map((_, i) => ({
  open: i < 6,
  ranges: i === 5 ? [{ start: "09:00", end: "14:00" }] : [{ start: "09:00", end: "14:00" }, { start: "16:00", end: "20:00" }],
}));

export function Wizard({ initialName }: { initialName: string }) {
  const [step, setStep] = useState(0);
  const [biz, setBiz] = useState({ name: initialName, sector: "peluqueria" as SectorKey, address: "", contactPhone: "" });
  const [svcs, setSvcs] = useState<Svc[]>(SECTORS.peluqueria.services.map((s) => ({ ...s })));
  const [team, setTeam] = useState<string[]>([""]);
  const [week, setWeek] = useState<Day[]>(defaultWeek());
  const [wa, setWa] = useState({ displayPhone: "", phoneNumberId: "", wabaId: "", accessToken: "" });
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const pickSector = (k: SectorKey) => { setBiz({ ...biz, sector: k }); setSvcs(SECTORS[k].services.map((s) => ({ ...s }))); };
  const titles = ["Tu negocio", "Servicios", "Horario y equipo", "WhatsApp"];

  function next() {
    setErr(null);
    if (step === 0 && !biz.name.trim()) return setErr("Pon el nombre del negocio.");
    if (step === 1 && !svcs.some((s) => s.name.trim())) return setErr("Añade al menos un servicio.");
    if (step === 2 && !team.some((t) => t.trim())) return setErr("Añade al menos un nombre.");
    if (step < 3) setStep(step + 1);
    else finish();
  }

  function finish() {
    start(async () => {
      const r = await completeOnboarding({
        business: biz, services: svcs, team: team.map((name) => ({ name })),
        hours: week.flatMap((d, i) => (d.open ? d.ranges.map((r) => ({ weekday: i + 1, ...r })) : [])),
        whatsapp: wa,
      });
      if (r?.error) setErr(r.error);
    });
  }

  return (
    <div className="card stack" style={{ padding: 24 }}>
      <div className="steps" aria-hidden="true">{titles.map((t, i) => <span key={t} className={i <= step ? "on" : ""} />)}</div>
      <div><span className="small muted">Paso {step + 1} de 4</span><h1 style={{ fontSize: 24 }}>{titles[step]}</h1></div>
      {err ? <div className="flash err" role="alert">{err}</div> : null}

      {step === 0 ? (
        <div className="stack">
          <label className="field">Nombre del negocio<input type="text" value={biz.name} onChange={(e) => setBiz({ ...biz, name: e.target.value })} /></label>
          <label className="field">Sector
            <select value={biz.sector} onChange={(e) => pickSector(e.target.value as SectorKey)}>
              {Object.entries(SECTORS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label className="field">Dirección<span className="hint">Se envía con la confirmación de la cita y un enlace a Google Maps</span><input type="text" value={biz.address} onChange={(e) => setBiz({ ...biz, address: e.target.value })} placeholder="Calle, número, ciudad" /></label>
          <label className="field">Teléfono para llamadas<input type="tel" value={biz.contactPhone} onChange={(e) => setBiz({ ...biz, contactPhone: e.target.value })} /></label>
        </div>
      ) : null}

      {step === 1 ? (
        <div className="stack">
          <p className="small muted" style={{ margin: 0 }}>Plantilla de {SECTORS[biz.sector].label.toLowerCase()}. Cambia nombres, minutos y precios, o añade los tuyos.</p>
          {svcs.map((s, i) => (
            <div key={i} className="row" style={{ flexWrap: "nowrap" }}>
              <input aria-label="Servicio" type="text" value={s.name} onChange={(e) => setSvcs(svcs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <input aria-label="Minutos" type="number" min={5} step={5} value={s.durationMin} onChange={(e) => setSvcs(svcs.map((x, j) => (j === i ? { ...x, durationMin: Number(e.target.value) } : x)))} style={{ width: 80 }} />
              <span className="small muted">min</span>
              <input aria-label="Precio" type="number" min={0} step={0.5} value={s.price} onChange={(e) => setSvcs(svcs.map((x, j) => (j === i ? { ...x, price: Number(e.target.value) } : x)))} style={{ width: 80 }} />
              <span className="small muted">€</span>
              <button type="button" className="btn ghost small" onClick={() => setSvcs(svcs.filter((_, j) => j !== i))} aria-label={`Quitar ${s.name}`}>✕</button>
            </div>
          ))}
          <div><button type="button" className="btn ghost small" onClick={() => setSvcs([...svcs, { name: "", durationMin: 30, price: 0 }])}>+ Añadir servicio</button></div>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="stack">
          <h3>¿Quién atiende?</h3>
          {team.map((t, i) => (
            <div key={i} className="row" style={{ flexWrap: "nowrap" }}>
              <input aria-label={`Profesional ${i + 1}`} type="text" value={t} placeholder={i === 0 ? "Tu nombre" : "Nombre"} onChange={(e) => setTeam(team.map((x, j) => (j === i ? e.target.value : x)))} />
              {team.length > 1 ? <button type="button" className="btn ghost small" onClick={() => setTeam(team.filter((_, j) => j !== i))} aria-label="Quitar">✕</button> : null}
            </div>
          ))}
          {team.length < 5 ? <div><button type="button" className="btn ghost small" onClick={() => setTeam([...team, ""])}>+ Añadir profesional</button></div> : null}
          <p className="small muted" style={{ margin: 0 }}>1 profesional: plan Solo (19 €/mes). De 2 a 5: plan Equipo (29 €/mes). Ahora tienes 14 días gratis.</p>
          <h3 style={{ marginTop: 10 }}>Horario de apertura</h3>
          <p className="small muted" style={{ margin: 0 }}>Se aplica a todo el equipo; luego puedes ajustarlo por persona en Ajustes.</p>
          {week.map((d, i) => (
            <div key={i} className="row" style={{ gap: 8 }}>
              <label className="check" style={{ width: 120 }}><input type="checkbox" checked={d.open} onChange={(e) => setWeek(week.map((x, j) => (j === i ? { ...x, open: e.target.checked } : x)))} />{WEEKDAYS[i]}</label>
              {d.open ? d.ranges.map((r, k) => (
                <span key={k} className="row" style={{ gap: 4 }}>
                  <input aria-label={`${WEEKDAYS[i]} abre`} type="time" value={r.start} style={{ width: 124 }} onChange={(e) => setWeek(week.map((x, j) => (j === i ? { ...x, ranges: x.ranges.map((y, l) => (l === k ? { ...y, start: e.target.value } : y)) } : x)))} />–
                  <input aria-label={`${WEEKDAYS[i]} cierra`} type="time" value={r.end} style={{ width: 124 }} onChange={(e) => setWeek(week.map((x, j) => (j === i ? { ...x, ranges: x.ranges.map((y, l) => (l === k ? { ...y, end: e.target.value } : y)) } : x)))} />
                </span>
              )) : <span className="small muted">Cerrado</span>}
              {d.open && d.ranges.length === 1 ? <button type="button" className="linkbtn small" onClick={() => setWeek(week.map((x, j) => (j === i ? { ...x, ranges: [...x.ranges, { start: "16:00", end: "20:00" }] } : x)))}>+ tarde</button> : null}
              {d.open && d.ranges.length === 2 ? <button type="button" className="linkbtn small" onClick={() => setWeek(week.map((x, j) => (j === i ? { ...x, ranges: x.ranges.slice(0, 1) } : x)))}>jornada continua</button> : null}
            </div>
          ))}
        </div>
      ) : null}

      {step === 3 ? (
        <div className="stack">
          <label className="field">Número de WhatsApp del negocio<span className="hint">Para el enlace wa.me y el QR</span><input type="tel" value={wa.displayPhone} onChange={(e) => setWa({ ...wa, displayPhone: e.target.value })} placeholder="+34 600 000 000" /></label>
          <details>
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>Conectar con la API de WhatsApp de Meta (puedes hacerlo luego)</summary>
            <div className="stack" style={{ marginTop: 10 }}>
              <p className="small muted" style={{ margin: 0 }}>Necesitas una cuenta de WhatsApp Business Platform en Meta. El número que conectes deja de funcionar en la app normal de WhatsApp (salvo con la coexistencia de Meta). Mientras no lo conectes, Turnio funciona en modo simulado y puedes probarlo todo desde el Simulador.</p>
              <label className="field">Phone Number ID<input type="text" value={wa.phoneNumberId} onChange={(e) => setWa({ ...wa, phoneNumberId: e.target.value })} /></label>
              <label className="field">WABA ID<input type="text" value={wa.wabaId} onChange={(e) => setWa({ ...wa, wabaId: e.target.value })} /></label>
              <label className="field">Token de acceso permanente<input type="password" autoComplete="off" value={wa.accessToken} onChange={(e) => setWa({ ...wa, accessToken: e.target.value })} /></label>
            </div>
          </details>
        </div>
      ) : null}

      <div className="row between" style={{ marginTop: 8 }}>
        {step > 0 ? <button type="button" className="btn ghost" onClick={() => { setErr(null); setStep(step - 1); }}>Atrás</button> : <span />}
        <button type="button" className="btn" onClick={next} disabled={pending}>{step < 3 ? "Siguiente" : pending ? "Guardando…" : "Terminar"}</button>
      </div>
    </div>
  );
}
