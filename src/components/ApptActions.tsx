"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { cancelByBusiness, setAppointmentStatus } from "@/app/(panel)/actions";

export function ApptActions({ id, customerId, status, started }: { id: number; customerId: number; status: string; started: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const r = await fn(); setErr(r.ok ? null : r.error ?? "Error"); });
  const active = ["pending", "confirmed", "risk"].includes(status);
  return (
    <div className="acts">
      {err ? <span className="small" style={{ color: "var(--risk)" }} role="alert">{err}</span> : null}
      {active || status === "no_show" ? <button className="btn ghost small" disabled={pending} onClick={() => act(() => setAppointmentStatus(id, "attended"))}>Atendida</button> : null}
      {(active && started) || status === "attended" ? <button className="btn dark small" disabled={pending} onClick={() => act(() => setAppointmentStatus(id, "no_show"))}>No vino</button> : null}
      {active && !started ? (
        <button className="btn danger small" disabled={pending} onClick={() => {
          if (confirm("¿Cancelar esta cita? Avisaremos al cliente por WhatsApp y el hueco se ofrecerá a la lista de espera.")) act(() => cancelByBusiness(id, true));
        }}>Cancelar</button>
      ) : null}
      <Link className="btn ghost small" href={`/conversaciones/${customerId}`}>Chat</Link>
    </div>
  );
}
