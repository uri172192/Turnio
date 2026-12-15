/**
 * Plantillas de utilidad que hay que aprobar en Meta. Se pueden crear desde
 * Ajustes › WhatsApp › «Enviar plantillas a Meta», o a mano en el Business Manager
 * copiando estos textos. Los botones son de respuesta rápida; su payload lo pone
 * Turnio al enviar (lleva el id de la cita o de la oferta).
 */
export type TemplateDef = {
  name: string;
  category: "UTILITY";
  language: "es";
  body: string; // con {{1}}, {{2}}…
  example: string[];
  buttons: string[]; // textos de los botones (máx. 20 caracteres)
};

export const TEMPLATES = {
  reminderFirst: {
    name: "turnio_recordatorio_24h",
    category: "UTILITY",
    language: "es",
    body: "Hola {{1}} 👋 Te recordamos tu cita en {{2}} {{3}} ({{4}}). ¿Vienes?",
    example: ["Laura", "Peluquería Marta", "mañana, jueves 17, a las 17:30", "Corte y peinado con Marta"],
    buttons: ["✅ Confirmo", "🔁 Cambiar hora", "❌ Cancelar"],
  },
  reminderSecond: {
    name: "turnio_recordatorio_2h",
    category: "UTILITY",
    language: "es",
    body: "{{1}}, tu cita en {{2}} es {{3}}. ¿Nos confirmas que vienes?",
    example: ["Laura", "Peluquería Marta", "hoy a las 17:30"],
    buttons: ["✅ Confirmo", "🔁 Cambiar hora", "❌ Cancelar"],
  },
  waitlistOffer: {
    name: "turnio_oferta_espera",
    category: "UTILITY",
    language: "es",
    body: "Hola {{1}}, se ha liberado un hueco {{2}} para {{3}} en {{4}}. ¿Lo quieres? La oferta caduca en {{5}} minutos.",
    example: ["Sergio", "hoy a las 17:30", "Corte hombre con Marta", "Peluquería Marta", "15"],
    buttons: ["Lo quiero", "No, gracias"],
  },
  changedByBusiness: {
    name: "turnio_cita_cambiada",
    category: "UTILITY",
    language: "es",
    body: "Hola {{1}}, {{2}} ha cambiado tu cita de {{3}}. Ahora es {{4}}. Si no te va bien, pulsa Cambiar hora.",
    example: ["Laura", "Peluquería Marta", "Corte mujer", "el viernes 18 a las 10:00"],
    buttons: ["✅ Me va bien", "🔁 Cambiar hora", "❌ Cancelar"],
  },
  cancelledByBusiness: {
    name: "turnio_cita_cancelada",
    category: "UTILITY",
    language: "es",
    body: "Hola {{1}}, {{2}} ha tenido que cancelar tu cita {{3}}. Lo sentimos. Puedes pedir otra hora cuando quieras.",
    example: ["Laura", "Peluquería Marta", "del jueves 17 a las 17:30"],
    buttons: ["Reservar otra hora"],
  },
} satisfies Record<string, TemplateDef>;

export type TemplateKey = keyof typeof TEMPLATES;

export function renderTemplate(def: TemplateDef, params: string[]) {
  return def.body.replace(/\{\{(\d+)\}\}/g, (_, n) => params[Number(n) - 1] ?? "");
}

/** Cuerpo para POST /{waba_id}/message_templates */
export function templateCreatePayload(def: TemplateDef) {
  return {
    name: def.name,
    category: def.category,
    language: def.language,
    components: [
      { type: "BODY", text: def.body, example: { body_text: [def.example] } },
      { type: "BUTTONS", buttons: def.buttons.map((text) => ({ type: "QUICK_REPLY", text })) },
    ],
  };
}
