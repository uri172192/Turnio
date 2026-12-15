import type { Business } from "../db/schema";
import { credentialsFor, GRAPH_VERSION } from "./client";
import { TEMPLATES, templateCreatePayload } from "./templates";

async function graph(path: string, token: string, init?: RequestInit) {
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, {
    ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: { message?: string } };
  return { ok: res.ok, json, error: json.error?.message };
}

/** Comprueba que el Phone Number ID y el token funcionan. */
export async function checkConnection(b: Business) {
  const c = credentialsFor(b);
  if (!c) return { ok: false, error: "Faltan el Phone Number ID o el token." };
  const r = await graph(`${c.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`, c.accessToken);
  return r.ok ? { ok: true, info: r.json as { display_phone_number?: string; verified_name?: string; quality_rating?: string } } : { ok: false, error: r.error };
}

/** Envía las 5 plantillas de utilidad a revisión de Meta. */
export async function submitTemplates(b: Business) {
  const c = credentialsFor(b);
  if (!c?.wabaId) return [{ name: "—", ok: false, error: "Falta el WABA ID (identificador de la cuenta de WhatsApp Business)." }];
  const out = [];
  for (const def of Object.values(TEMPLATES)) {
    const r = await graph(`${c.wabaId}/message_templates`, c.accessToken, { method: "POST", body: JSON.stringify(templateCreatePayload(def)) });
    out.push({ name: def.name, ok: r.ok, error: r.error });
  }
  return out;
}

export async function templateStatuses(b: Business) {
  const c = credentialsFor(b);
  if (!c?.wabaId) return null;
  const r = await graph(`${c.wabaId}/message_templates?fields=name,status&limit=100`, c.accessToken);
  if (!r.ok) return null;
  const data = (r.json.data as { name: string; status: string }[]) ?? [];
  return Object.fromEntries(data.map((d) => [d.name, d.status]));
}
