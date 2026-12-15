import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "../db";
import { messages, type Business } from "../db/schema";
import { clip, LIMITS, type OutMessage } from "./types";

export const GRAPH_VERSION = process.env.WHATSAPP_API_VERSION || "v26.0";

export type WaCredentials = { phoneNumberId: string; accessToken: string; wabaId?: string };

/**
 * Credenciales de Meta para un negocio: primero las guardadas en Ajustes,
 * si no, las de las variables de entorno (útil con un solo número de prueba).
 */
export function credentialsFor(b: Pick<Business, "waPhoneNumberId" | "waAccessToken" | "waWabaId">): WaCredentials | null {
  const phoneNumberId = b.waPhoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID || "";
  const accessToken = b.waAccessToken || process.env.WHATSAPP_ACCESS_TOKEN || "";
  const wabaId = b.waWabaId || process.env.WHATSAPP_WABA_ID || undefined;
  return phoneNumberId && accessToken ? { phoneNumberId, accessToken, wabaId } : null;
}

/** «meta» solo si WHATSAPP_MODE=meta y hay credenciales; si no, todo va al simulador. */
export function modeFor(b: Pick<Business, "waPhoneNumberId" | "waAccessToken" | "waWabaId">): "meta" | "simulated" {
  return process.env.WHATSAPP_MODE === "meta" && credentialsFor(b) ? "meta" : "simulated";
}

/** Convierte nuestro mensaje en el cuerpo JSON de la Cloud API. */
export function toGraphPayload(to: string, m: OutMessage): Record<string, unknown> {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
  switch (m.kind) {
    case "text":
      return { ...base, type: "text", text: { body: m.body, preview_url: true } };
    case "buttons":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: m.body },
          ...(m.footer ? { footer: { text: clip(m.footer, 60) } } : {}),
          action: {
            buttons: m.buttons.slice(0, LIMITS.maxButtons).map((b) => ({ type: "reply", reply: { id: b.id, title: clip(b.title, LIMITS.buttonTitle) } })),
          },
        },
      };
    case "list":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: m.body },
          ...(m.footer ? { footer: { text: clip(m.footer, 60) } } : {}),
          action: {
            button: clip(m.button, LIMITS.listButton),
            sections: m.sections.map((s) => ({
              title: clip(s.title, LIMITS.sectionTitle),
              rows: s.rows.map((r) => ({ id: r.id, title: clip(r.title, LIMITS.rowTitle), ...(r.description ? { description: clip(r.description, LIMITS.rowDesc) } : {}) })),
            })),
          },
        },
      };
    case "document":
      return { ...base, type: "document", document: { link: m.link, filename: m.filename, ...(m.caption ? { caption: m.caption } : {}) } };
    case "template":
      return {
        ...base,
        type: "template",
        template: {
          name: m.name,
          language: { code: m.language },
          components: [
            { type: "body", parameters: m.params.map((text) => ({ type: "text", text })) },
            ...m.buttons.map((b, i) => ({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload: b.id }] })),
          ],
        },
      };
  }
}

export function previewText(m: OutMessage) {
  switch (m.kind) {
    case "template":
      return m.preview;
    case "document":
      return m.caption ?? m.filename;
    default:
      return m.body;
  }
}

export type SendResult = { messageId: number; waMessageId: string | null; ok: boolean; error?: string };

/**
 * Envía un mensaje y lo guarda en el registro. En modo simulado no sale nada
 * de la app: el mensaje aparece en el Simulador del panel.
 */
export async function sendMessage(
  b: Business,
  to: string,
  m: OutMessage,
  opts: { customerId?: number | null; author?: "bot" | "business" | "system" } = {},
): Promise<SendResult> {
  const mode = modeFor(b);
  let waMessageId: string | null = null;
  let status = mode === "meta" ? "sent" : "simulated";
  let error: string | undefined;

  if (mode === "meta") {
    const cred = credentialsFor(b)!;
    try {
      const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${cred.phoneNumberId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${cred.accessToken}` },
        body: JSON.stringify(toGraphPayload(to, m)),
      });
      const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string } };
      if (!res.ok) {
        status = "failed";
        error = json.error?.message ?? `HTTP ${res.status}`;
      } else {
        waMessageId = json.messages?.[0]?.id ?? null;
      }
    } catch (e) {
      status = "failed";
      error = (e as Error).message;
    }
  }

  const [row] = await db
    .insert(messages)
    .values({
      businessId: b.id,
      customerId: opts.customerId ?? null,
      phone: to,
      direction: "out",
      author: opts.author ?? "bot",
      kind: m.kind,
      body: previewText(m),
      payload: m as unknown as Record<string, unknown>,
      waMessageId,
      status,
    })
    .returning({ id: messages.id });
  if (error) console.error(`[whatsapp] Error enviando a ${to}:`, error);
  return { messageId: row.id, waMessageId, ok: status !== "failed", error };
}

/** Verifica la cabecera X-Hub-Signature-256 del webhook con el App Secret de Meta. */
export function verifySignature(rawBody: string, header: string | null, appSecret = process.env.WHATSAPP_APP_SECRET) {
  if (!appSecret) return process.env.NODE_ENV !== "production"; // en desarrollo se permite sin secreto
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const got = header.slice(7);
  return got.length === expected.length && timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}
