import { requireUser } from "@/lib/auth";
import { monthResults } from "@/lib/metrics";
import { planOf } from "@/lib/business";
import { remindersUsedThisMonth } from "@/lib/reminders";
import { euros } from "@/lib/time";

export const dynamic = "force-dynamic";
const pct = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(v < 0.1 && v > 0 ? 1 : 0).replace(".", ",")} %`);

export default async function ResultsPage() {
  const { business: b } = await requireUser();
  const r = await monthResults(b);
  const used = await remindersUsedThisMonth(b);
  const plan = planOf(b);
  const max = Math.max(0.2, ...r.weeks.map((w) => w.rate ?? 0));
  return (
    <>
      <div className="page-head"><div><h1>Resultados</h1><p>{r.monthLabel.charAt(0).toUpperCase() + r.monthLabel.slice(1)}</p></div></div>
      <div className="card" style={{ background: "var(--brand)", color: "#fff", borderColor: "var(--brand)" }}>
        <div className="small" style={{ opacity: .85 }}>Citas perdidas por no-show este mes</div>
        <div className="row" style={{ alignItems: "baseline", gap: 14 }}>
          <span style={{ fontFamily: "var(--display)", fontSize: 44, fontWeight: 700 }}>{pct(r.noShowRate)}</span>
          {r.baseline !== null ? <span>antes de los recordatorios: {pct(r.baseline)}</span> : null}
        </div>
        <div className="small" style={{ opacity: .85 }}>{r.noShows} no-shows de {r.noShows + r.attended} citas pasadas. Objetivo: menos del 5 %.</div>
      </div>
      <div className="grid cols-4" style={{ marginTop: 14 }}>
        <div className="stat"><div className="n">{euros(r.savedCents)}</div><div className="l">salvados este mes</div></div>
        <div className="stat"><div className="n">{r.recovered}</div><div className="l">huecos recuperados por la lista de espera</div></div>
        <div className="stat"><div className="n">{pct(r.confirmRate)}</div><div className="l">confirman tras el aviso de 24 h</div></div>
        <div className="stat"><div className="n">{pct(r.viaWa)}</div><div className="l">de las reservas llegan por WhatsApp</div></div>
      </div>
      <p className="small muted">Euros salvados = huecos recuperados por la lista de espera + cancelaciones avisadas con tiempo ({r.earlyCancels} este mes), al precio de cada servicio.</p>
      <div className="section-title"><h2>No-shows por semana</h2></div>
      <div className="card">
        <div className="bars">
          {r.weeks.map((w) => (
            <div key={w.label} className="bar">
              <span>{w.label}</span>
              <div className="track" role="img" aria-label={`${w.label}: ${pct(w.rate)}`}><div className={`fill ${w.pre ? "pre" : ""}`} style={{ width: `${((w.rate ?? 0) / max) * 100}%` }} /></div>
              <span>{pct(w.rate)}</span>
            </div>
          ))}
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>En gris, las semanas antes de activar los recordatorios.</p>
      </div>
      <div className="section-title"><h2>Recordatorios</h2></div>
      <div className="card">
        <div className="row between"><span>{used} de {plan.reminders.toLocaleString("es-ES")} recordatorios usados este mes</span><span className="muted small">Plan {plan.name}</span></div>
        <div className="track" style={{ background: "var(--soft)", borderRadius: 6, height: 10, marginTop: 8, overflow: "hidden" }}><div style={{ width: `${Math.min(100, (used / plan.reminders) * 100)}%`, height: "100%", background: used > plan.reminders ? "var(--accent)" : "var(--brand)" }} /></div>
        {used > plan.reminders ? <p className="small muted">Has pasado el cupo: {used - plan.reminders} extra (3 € por cada 100).</p> : null}
      </div>
    </>
  );
}
