import type { InMessage } from "./types";

type WaWebhook = {
  object?: string;
  entry?: {
    id: string;
    changes?: {
      field: string;
      value: {
        metadata?: { phone_number_id: string; display_phone_number?: string };
        contacts?: { wa_id: string; profile?: { name?: string } }[];
        messages?: {
          from: string;
          id: string;
          type: string;
          text?: { body: string };
          button?: { payload?: string; text?: string };
          interactive?: { type: string; button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
        }[];
        statuses?: { id: string; status: string; recipient_id: string; errors?: { title?: string }[] }[];
      };
    }[];
  }[];
};

export type ParsedWebhook = {
  inbound: { phoneNumberId: string; msg: InMessage }[];
  statuses: { phoneNumberId: string; waMessageId: string; status: string; error?: string }[];
};

export function parseWebhook(body: unknown): ParsedWebhook {
  const out: ParsedWebhook = { inbound: [], statuses: [] };
  const w = body as WaWebhook;
  if (w?.object !== "whatsapp_business_account") return out;
  for (const entry of w.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      if (ch.field !== "messages") continue;
      const v = ch.value;
      const pnid = v.metadata?.phone_number_id ?? "";
      const names = new Map((v.contacts ?? []).map((c) => [c.wa_id, c.profile?.name]));
      for (const m of v.messages ?? []) {
        const msg: InMessage = { from: m.from, profileName: names.get(m.from) ?? undefined, waMessageId: m.id };
        if (m.type === "text") msg.text = m.text?.body ?? "";
        else if (m.type === "button") {
          // respuesta rápida de una plantilla
          msg.replyId = m.button?.payload;
          msg.replyTitle = m.button?.text;
        } else if (m.type === "interactive") {
          const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
          msg.replyId = r?.id;
          msg.replyTitle = r?.title;
        } else {
          msg.text = ""; // audio, imagen, etc.: el bot responde con el menú
        }
        out.inbound.push({ phoneNumberId: pnid, msg });
      }
      for (const s of v.statuses ?? []) {
        out.statuses.push({ phoneNumberId: pnid, waMessageId: s.id, status: s.status, error: s.errors?.[0]?.title });
      }
    }
  }
  return out;
}
