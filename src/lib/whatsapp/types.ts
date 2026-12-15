export type Button = { id: string; title: string };
export type ListRow = { id: string; title: string; description?: string };
export type ListSection = { title: string; rows: ListRow[] };

/** Mensaje de salida, independiente de si se envía a Meta o al simulador. */
export type OutMessage =
  | { kind: "text"; body: string }
  | { kind: "buttons"; body: string; buttons: Button[]; footer?: string }
  | { kind: "list"; body: string; button: string; sections: ListSection[]; footer?: string }
  | { kind: "document"; link: string; filename: string; caption?: string }
  | {
      kind: "template";
      /** Nombre de la plantilla aprobada en Meta (ver src/lib/whatsapp/templates.ts). */
      name: string;
      language: string;
      /** Parámetros {{1}}, {{2}}… del cuerpo. */
      params: string[];
      /** Botones de respuesta rápida: el id viaja como payload. */
      buttons: Button[];
      /** Texto ya renderizado, para el registro y el simulador. */
      preview: string;
    };

/** Mensaje de entrada normalizado (webhook de Meta o simulador). */
export type InMessage = {
  from: string; // teléfono E.164 sin '+'
  profileName?: string;
  waMessageId?: string;
  text?: string; // texto libre
  replyId?: string; // id del botón o fila pulsada
  replyTitle?: string;
};

export const LIMITS = { buttonTitle: 20, maxButtons: 3, rowTitle: 24, rowDesc: 72, maxRows: 10, listButton: 20, sectionTitle: 24 };

export function clip(s: string, n: number) {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}
