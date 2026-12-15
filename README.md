# Turnio

Reservas por WhatsApp con recordatorios automáticos para pequeños negocios con cita previa
(peluquerías, barberías, estética, fisios, osteópatas, podólogos). El objetivo: bajar los
no-shows de un 15–20 % a menos del 5 %.

- **Clientes**: reservan desde WhatsApp con botones y listas (servicio → profesional → día → hora → confirmar), sin app ni registro.
- **Recordatorios**: aviso 24 h antes con *Confirmo / Cambiar hora / Cancelar*, y otro 2 h antes solo si no ha confirmado. Entre 9:00 y 21:00; si toca fuera, se adelanta a las 20:00.
- **Lista de espera**: cuando alguien cancela, el hueco se ofrece por orden; la oferta caduca en 15 min (5 si es en menos de 3 h) y el primero que acepta se lo queda. Si en 1 h nadie lo quiere, vuelve a la agenda.
- **Panel** (pensado para el móvil): Hoy, Agenda, Conversaciones, Lista de espera, Clientes, Resultados y Ajustes, más un **Simulador de WhatsApp** para probarlo todo sin Meta.

## Puesta en marcha en local (5 minutos)

Requisitos: Node 20+ y Postgres 14+ (o Docker).

```bash
npm install
docker compose up -d            # Postgres local (o usa el tuyo / Supabase)
cp .env.example .env            # y rellena SESSION_SECRET (openssl rand -hex 32)
npm run db:migrate
npm run db:seed                 # demo «Peluquería Marta»
npm run dev
```

Abre http://localhost:3000 y entra con **demo@turnio.app / demo1234**, o crea tu negocio en `/registro`
(alta en 4 pasos con plantillas por sector, enlace `wa.me` y QR para imprimir).

En desarrollo la cola de recordatorios corre sola dentro del servidor cada 30 s.

### Probar el bot sin Meta (modo simulado)

Con `WHATSAPP_MODE=simulated` (por defecto) ningún mensaje sale de la app. Ve a **Simulador**:
escribe «Hola» y reserva como si fueras un cliente. En la columna de la derecha puedes forzar
cualquier recordatorio programado con **Enviar ya** y contestarlo con los botones. Las
cancelaciones disparan la lista de espera y verás la oferta en el chat del siguiente de la lista.

## Conectar WhatsApp de verdad (Meta Cloud API)

1. En [developers.facebook.com](https://developers.facebook.com/) crea una app de tipo *Business* y añade el producto **WhatsApp**.
2. En *WhatsApp › Configuración de la API* apunta el **Phone Number ID** y el **WABA ID** (ID de la cuenta de WhatsApp Business). Crea un **token permanente** con un usuario del sistema en el Business Manager (permisos `whatsapp_business_messaging` y `whatsapp_business_management`).
3. En *WhatsApp › Configuración › Webhook*:
   - URL de devolución de llamada: `https://TU-DOMINIO/api/whatsapp/webhook`
   - Token de verificación: el valor de `WHATSAPP_VERIFY_TOKEN`
   - Suscribe el campo **messages**.
4. En el servidor pon `WHATSAPP_MODE=meta`, `WHATSAPP_VERIFY_TOKEN` y `WHATSAPP_APP_SECRET` (App Secret de la app, para verificar la firma de cada webhook).
5. En Turnio › **Ajustes › WhatsApp** pega el número, Phone Number ID, WABA ID y token, pulsa **Probar conexión** y después **Enviar plantillas a Meta**. Las 5 plantillas de utilidad (recordatorio 24 h, recordatorio 2 h, oferta de lista de espera, cita cambiada y cita cancelada por el negocio) están en `src/lib/whatsapp/templates.ts`. Hasta que Meta las apruebe, los recordatorios fallarán (se ve en el registro).

Cada negocio puede tener su propio número (se guarda en su ficha); el webhook identifica el negocio por `phone_number_id`.
Para un piloto con un solo número también puedes ponerlo en las variables `WHATSAPP_*` y `WHATSAPP_DEFAULT_BUSINESS_ID`.

> Pendiente para producción multi-cliente: el **registro integrado de Meta (Embedded Signup)** como *Tech Provider*, para que cada negocio conecte su número con un clic en vez de pegar credenciales. El resto del flujo ya está preparado para varios números.

Reglas de Meta a tener en cuenta: el bot solo gestiona reservas (no es un chatbot general), los mensajes fuera de la ventana de 24 h deben ser plantillas aprobadas, y el número empieza con un límite diario de envíos.

## Desplegar

**Vercel + Supabase (Frankfurt)**, como recomendaba el documento del MVP:

1. Crea un proyecto en Supabase en `eu-central-1` y copia la cadena de conexión del *pooler* (modo transacción, puerto 6543) en `DATABASE_URL`. Ejecuta `npm run db:migrate` una vez apuntando a esa base.
2. Importa el repo en Vercel, añade las variables de `.env.example` y despliega. `vercel.json` fija la región `fra1`.
3. **Cola**: `vercel.json` llama a `/api/cron/tick` cada minuto (los crons por minuto requieren el plan Pro de Vercel). En el plan gratuito usa [cron-job.org](https://cron-job.org) u otro servicio que llame cada minuto a `https://TU-DOMINIO/api/cron/tick?secret=CRON_SECRET`.

**Servidor propio / Railway / Fly**: `npm run build && npm start` y, aparte, `npm run worker` (ejecuta la cola cada 30 s). O pon `INTERNAL_CRON=true` si solo tienes una instancia.

### Pagos (Stripe)

Crea dos precios mensuales recurrentes (Solo 19 €, Equipo 29 €) y pon sus IDs en `STRIPE_PRICE_SOLO` y `STRIPE_PRICE_EQUIPO`, junto con `STRIPE_SECRET_KEY`. Webhook de Stripe → `https://TU-DOMINIO/api/stripe/webhook` con los eventos `checkout.session.completed` y `customer.subscription.*` (secreto en `STRIPE_WEBHOOK_SECRET`). Activa tarjeta y SEPA en *Settings › Payment methods* y el portal de cliente. El cobro de recordatorios extra (3 € / 100) se muestra en el panel pero aún no se factura automáticamente.

## Arquitectura

Monolito Next.js 16 (App Router) + TypeScript + Postgres (Drizzle ORM).

```
src/lib/availability.ts   Cálculo único de huecos libres (bot y panel usan el mismo)
src/lib/appointments.ts   Crear, confirmar, cancelar, mover, atendida / no vino
src/lib/reminders.ts      Reglas de recordatorios y envío (FOR UPDATE SKIP LOCKED)
src/lib/waitlist.ts       Lista de espera: ofertas, caducidad, aceptación atómica
src/lib/bot/engine.ts     Motor de conversación de WhatsApp
src/lib/whatsapp/         Cliente de la Cloud API, plantillas, parser del webhook
src/lib/jobs.ts           Un «tic» de la cola (cron / worker / cola interna)
src/app/(panel)/          Pantallas del panel
src/app/api/              Webhook de WhatsApp, cron, .ics, simulador, Stripe
migrations/               SQL (incluye la restricción de exclusión contra solapes)
```

- **Sin dobles reservas**: una restricción `EXCLUDE USING gist` en Postgres impide dos citas activas solapadas del mismo profesional, además de la comprobación de disponibilidad.
- **Cambiar hora**: la cita antigua se libera solo cuando la nueva queda guardada (una transacción).
- **Riesgo**: una cita sin confirmar a 1 h se marca en rojo en Hoy; el sistema nunca cancela solo.
- **RGPD**: datos en la UE, aviso de privacidad en la primera reserva, borrado de datos de un cliente desde su ficha y ningún dato clínico (solo notas operativas).
- Cada consulta del panel se filtra por `business_id` del usuario. Si usas Supabase con su API pública, añade además políticas RLS; Turnio se conecta con un rol de servidor y no expone la base al navegador.

## Pruebas

```bash
createdb turnio_test   # una vez
npm test               # 12 pruebas: reglas de recordatorios y flujos completos con base de datos
```

Las pruebas cubren la reserva completa por WhatsApp, recordatorio y confirmación en un toque,
dobles reservas simultáneas, cancelación → oferta → caducidad → siguiente → dos aceptaciones a la vez,
liberación del hueco tras 1 h, cambio de hora, límite de 2 h para cancelar y la pausa del bot.
