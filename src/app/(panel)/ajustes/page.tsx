import { and, asc, eq, gt } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { services, staff, timeOff, workingHours } from "@/lib/db/schema";
import { planOf, settingsOf, waMeLink, PLANS } from "@/lib/business";
import { modeFor } from "@/lib/whatsapp/client";
import { TEMPLATES } from "@/lib/whatsapp/templates";
import { appUrl } from "@/lib/bot/texts";
import { qrSvg } from "@/lib/qr";
import { remindersUsedThisMonth } from "@/lib/reminders";
import { hhmm, isoDate, now } from "@/lib/time";
import { BlockTimeButton } from "../agenda/block-time";
import { BusinessForm, RulesForm, ServicesEditor, StaffEditor, TimeOffList, WhatsAppForm } from "./forms";

export const dynamic = "force-dynamic";

const fmtDate = (d: string) => d.split("-").reverse().join("/");

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ billing?: string }> }) {
  const { business: b } = await requireUser();
  const sp = await searchParams;
  const st = settingsOf(b);
  const [svcs, team, hours, offs, used] = await Promise.all([
    db.select().from(services).where(eq(services.businessId, b.id)).orderBy(asc(services.sort), asc(services.id)),
    db.select().from(staff).where(eq(staff.businessId, b.id)).orderBy(asc(staff.sort), asc(staff.id)),
    db.select().from(workingHours).where(eq(workingHours.businessId, b.id)),
    db.select().from(timeOff).where(and(eq(timeOff.businessId, b.id), gt(timeOff.endAt, now()))).orderBy(asc(timeOff.startAt)),
    remindersUsedThisMonth(b),
  ]);
  const link = waMeLink(b);
  const qr = link ? await qrSvg(link) : null;
  const plan = planOf(b);
  const tz = b.timezone;
  const offItems = offs.map((o) => ({
    id: o.id,
    label: `${o.staffId ? team.find((s) => s.id === o.staffId)?.name : "Todo el negocio"} · ${fmtDate(isoDate(o.startAt, tz))} ${hhmm(o.startAt, tz)} → ${fmtDate(isoDate(o.endAt, tz))} ${hhmm(o.endAt, tz)}${o.reason ? ` · ${o.reason}` : ""}`,
  }));
  const stripeReady = !!process.env.STRIPE_SECRET_KEY;
  const trialLeft = Math.ceil((b.trialEndsAt.getTime() - Date.now()) / 86_400_000);

  return (
    <>
      <div className="page-head"><div><h1>Ajustes</h1><p>Negocio, servicios, equipo, recordatorios y conexión</p></div></div>
      <nav className="row small" style={{ marginBottom: 10 }} aria-label="Secciones">
        <a href="#negocio">Negocio</a><a href="#servicios">Servicios</a><a href="#equipo">Equipo y horarios</a><a href="#bloqueos">Vacaciones</a><a href="#reglas">Recordatorios y reglas</a><a href="#whatsapp">WhatsApp</a><a href="#plan">Plan</a>
      </nav>

      <section id="negocio"><div className="section-title"><h2>Negocio</h2></div>
        <div className="card"><BusinessForm b={{ name: b.name, address: b.address, mapsUrl: b.mapsUrl, contactPhone: b.contactPhone, timezone: b.timezone, welcomeText: st.welcomeText }} /></div>
      </section>

      <section id="servicios"><div className="section-title"><h2>Servicios</h2></div>
        <ServicesEditor services={svcs} />
      </section>

      <section id="equipo"><div className="section-title"><h2>Equipo y horarios</h2><span className="small muted">Plan {plan.name}: hasta {plan.maxStaff} {plan.maxStaff === 1 ? "profesional" : "profesionales"}</span></div>
        {team.map((m) => (
          <StaffEditor key={m.id} services={svcs.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name }))}
            member={{ id: m.id, name: m.name, color: m.color, serviceIds: m.serviceIds, active: m.active, hours: hours.filter((h) => h.staffId === m.id).sort((a, c) => a.weekday - c.weekday || a.startTime.localeCompare(c.startTime)).map((h) => ({ weekday: h.weekday, start: h.startTime.slice(0, 5), end: h.endTime.slice(0, 5) })) }} />
        ))}
        <StaffEditor member={null} services={svcs.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name }))} />
      </section>

      <section id="bloqueos"><div className="section-title"><h2>Vacaciones, festivos y bloqueos</h2><BlockTimeButton staff={team.map((s) => ({ id: s.id, name: s.name }))} defaultDate={isoDate(now(), tz)} label="+ Añadir" /></div>
        <div className="card"><TimeOffList items={offItems} /></div>
      </section>

      <section id="reglas"><div className="section-title"><h2>Recordatorios y reglas</h2></div>
        <RulesForm s={st} />
      </section>

      <section id="whatsapp"><div className="section-title"><h2>WhatsApp</h2></div>
        <div className="card stack">
          <WhatsAppForm mode={modeFor(b)} envMode={process.env.WHATSAPP_MODE ?? "simulated"} webhookUrl={`${appUrl()}/api/whatsapp/webhook`}
            w={{ displayPhone: b.waDisplayPhone, phoneNumberId: b.waPhoneNumberId ?? "", wabaId: b.waWabaId ?? "", hasToken: !!b.waAccessToken }} />
          <hr />
          <div className="row" style={{ alignItems: "flex-start", gap: 24 }}>
            {qr ? <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} /> : null}
            <div className="stack" style={{ flex: 1, minWidth: 240 }}>
              <h3>Tu enlace para reservar</h3>
              {link ? <><a href={link} target="_blank" rel="noreferrer">{link}</a><p className="small muted" style={{ margin: 0 }}>Ponlo en Instagram, Google Maps y la web. Imprime el QR para el mostrador.</p><a className="btn ghost small" href="/alta/listo" style={{ alignSelf: "flex-start" }}>Ver cartel para imprimir</a></> : <p className="muted small">Pon tu número de WhatsApp arriba para generar el enlace y el QR.</p>}
            </div>
          </div>
          <hr />
          <h3>Plantillas para aprobar en Meta (categoría utilidad)</h3>
          <ul className="lines">{Object.values(TEMPLATES).map((t) => (
            <li key={t.name} style={{ alignItems: "flex-start" }}><code className="small" style={{ minWidth: 190 }}>{t.name}</code><span className="small">{t.body}<br /><span className="muted">Botones: {t.buttons.join(" · ")}</span></span></li>
          ))}</ul>
        </div>
      </section>

      <section id="plan"><div className="section-title"><h2>Plan y facturación</h2></div>
        {sp.billing === "ok" ? <div className="flash ok">¡Gracias! Tu suscripción está activa.</div> : null}
        {sp.billing === "noconfig" ? <div className="flash err">Los pagos aún no están configurados en el servidor (faltan las claves de Stripe).</div> : null}
        <div className="card stack">
          <div className="row between">
            <div><b>{plan.name}</b>{b.plan === "trial" ? <span className="muted"> · {trialLeft > 0 ? `quedan ${trialLeft} días` : "terminada"}</span> : <span className="muted"> · {plan.priceEur} €/mes + IVA{b.subscriptionStatus ? ` · ${b.subscriptionStatus}` : ""}</span>}</div>
            <span className="small muted">{used} de {plan.reminders.toLocaleString("es-ES")} recordatorios este mes</span>
          </div>
          <div className="grid cols-2">
            {(["solo", "equipo"] as const).map((k) => (
              <form key={k} method="post" action="/api/stripe/checkout" className="card stack" style={{ margin: 0 }}>
                <input type="hidden" name="plan" value={k} />
                <b>{PLANS[k].name} · {PLANS[k].priceEur} €/mes</b>
                <span className="small muted">{PLANS[k].maxStaff === 1 ? "1 profesional" : `Hasta ${PLANS[k].maxStaff} profesionales`} · {PLANS[k].reminders.toLocaleString("es-ES")} recordatorios/mes</span>
                <button className="btn small" disabled={b.plan === k && b.subscriptionStatus === "active"}>{b.plan === k && b.subscriptionStatus === "active" ? "Tu plan" : "Elegir"}</button>
              </form>
            ))}
          </div>
          {b.stripeCustomerId ? <form method="post" action="/api/stripe/portal"><button className="btn ghost small">Facturas y método de pago</button></form> : null}
          {!stripeReady ? <p className="small muted" style={{ margin: 0 }}>Pagos con Stripe sin configurar en este servidor.</p> : null}
        </div>
      </section>
    </>
  );
}
