-- Turnio: esquema inicial (Postgres 14+ / Supabase)
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE businesses (
  id              serial PRIMARY KEY,
  name            text NOT NULL,
  slug            text UNIQUE NOT NULL,
  sector          text NOT NULL DEFAULT 'peluqueria',
  address         text NOT NULL DEFAULT '',
  maps_url        text NOT NULL DEFAULT '',
  contact_phone   text NOT NULL DEFAULT '',
  timezone        text NOT NULL DEFAULT 'Europe/Madrid',
  -- WhatsApp (Meta Cloud API). Vacío = se usan las variables de entorno.
  wa_display_phone   text NOT NULL DEFAULT '',
  wa_phone_number_id text UNIQUE,
  wa_waba_id         text,
  wa_access_token    text,
  -- Plan y facturación
  plan            text NOT NULL DEFAULT 'trial',          -- trial | solo | equipo
  trial_ends_at   timestamptz NOT NULL DEFAULT now() + interval '14 days',
  stripe_customer_id     text,
  stripe_subscription_id text,
  subscription_status    text,
  -- Ajustes de recordatorios y reglas
  settings        jsonb NOT NULL DEFAULT '{}'::jsonb,
  onboarded       boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            serial PRIMARY KEY,
  business_id   integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  email         text UNIQUE NOT NULL,
  name          text NOT NULL DEFAULT '',
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE staff (
  id          serial PRIMARY KEY,
  business_id integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        text NOT NULL,
  color       text NOT NULL DEFAULT '#0E5A5F',
  service_ids integer[] NOT NULL DEFAULT '{}',   -- vacío = hace todos los servicios
  active      boolean NOT NULL DEFAULT true,
  sort        integer NOT NULL DEFAULT 0
);

CREATE TABLE services (
  id             serial PRIMARY KEY,
  business_id    integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name           text NOT NULL,
  duration_min   integer NOT NULL CHECK (duration_min > 0),
  price_cents    integer NOT NULL DEFAULT 0,
  buffer_min     integer NOT NULL DEFAULT 0,
  active         boolean NOT NULL DEFAULT true,
  sort           integer NOT NULL DEFAULT 0
);

CREATE TABLE working_hours (
  id          serial PRIMARY KEY,
  business_id integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  staff_id    integer NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  weekday     integer NOT NULL CHECK (weekday BETWEEN 1 AND 7),  -- 1 = lunes
  start_time  time NOT NULL,
  end_time    time NOT NULL CHECK (end_time > start_time)
);

-- Excepciones: vacaciones, festivos, días cerrados y horas bloqueadas desde la agenda.
-- staff_id NULL = afecta a todo el negocio.
CREATE TABLE time_off (
  id          serial PRIMARY KEY,
  business_id integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  staff_id    integer REFERENCES staff(id) ON DELETE CASCADE,
  start_at    timestamptz NOT NULL,
  end_at      timestamptz NOT NULL CHECK (end_at > start_at),
  reason      text NOT NULL DEFAULT ''
);

CREATE TABLE customers (
  id                  serial PRIMARY KEY,
  business_id         integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  phone               text NOT NULL,                 -- E.164 sin '+', como lo envía WhatsApp
  name                text NOT NULL DEFAULT '',
  consent_at          timestamptz,
  no_show_count       integer NOT NULL DEFAULT 0,
  notes               text NOT NULL DEFAULT '',
  blocked             boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, phone)
);

CREATE TABLE appointments (
  id           serial PRIMARY KEY,
  business_id  integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id  integer NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  staff_id     integer NOT NULL REFERENCES staff(id),
  service_id   integer NOT NULL REFERENCES services(id),
  start_at     timestamptz NOT NULL,
  end_at       timestamptz NOT NULL CHECK (end_at > start_at),
  status       text NOT NULL DEFAULT 'pending',  -- pending | confirmed | cancelled | attended | no_show
  source       text NOT NULL DEFAULT 'whatsapp', -- whatsapp | manual | waitlist
  price_cents  integer NOT NULL DEFAULT 0,
  cancelled_at timestamptz,
  cancelled_by text,                              -- customer | business
  confirmed_at timestamptz,
  rescheduled_from integer REFERENCES appointments(id),
  ics_token    text NOT NULL DEFAULT md5(random()::text),
  created_at   timestamptz NOT NULL DEFAULT now(),
  -- Nunca dos citas activas solapadas del mismo profesional.
  CONSTRAINT appointments_no_overlap EXCLUDE USING gist (
    staff_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&
  ) WHERE (status IN ('pending', 'confirmed'))
);
CREATE INDEX appointments_business_start ON appointments (business_id, start_at);

CREATE TABLE reminders (
  id             serial PRIMARY KEY,
  business_id    integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  appointment_id integer NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  kind           text NOT NULL,                  -- first | second
  scheduled_at   timestamptz NOT NULL,
  status         text NOT NULL DEFAULT 'scheduled', -- scheduled | sent | skipped | cancelled | failed
  sent_at        timestamptz,
  wa_message_id  text,
  delivery_status text,                          -- sent | delivered | read | failed
  error          text
);
CREATE INDEX reminders_due ON reminders (status, scheduled_at);

-- Huecos liberados por una cancelación, que se ofrecen a la lista de espera.
CREATE TABLE freed_slots (
  id            serial PRIMARY KEY,
  business_id   integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  staff_id      integer NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  start_at      timestamptz NOT NULL,
  end_at        timestamptz NOT NULL,
  source_appointment_id integer REFERENCES appointments(id) ON DELETE SET NULL,
  status        text NOT NULL DEFAULT 'offering', -- offering | filled | released
  release_at    timestamptz NOT NULL,             -- si nadie acepta, vuelve a la agenda normal
  filled_appointment_id integer REFERENCES appointments(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE waitlist_entries (
  id            serial PRIMARY KEY,
  business_id   integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id   integer NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  service_id    integer NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  staff_id      integer REFERENCES staff(id) ON DELETE SET NULL,  -- NULL = cualquiera
  date          date NOT NULL,
  part_of_day   text NOT NULL DEFAULT 'any',       -- morning | afternoon | any
  status        text NOT NULL DEFAULT 'waiting',   -- waiting | offered | accepted | expired | removed
  offer_slot_id integer REFERENCES freed_slots(id) ON DELETE SET NULL,
  offer_expires_at timestamptz,
  declined_slot_ids integer[] NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE conversations (
  id            serial PRIMARY KEY,
  business_id   integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id   integer NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  step          text NOT NULL DEFAULT 'idle',
  data          jsonb NOT NULL DEFAULT '{}'::jsonb,
  paused_until  timestamptz,
  needs_human   boolean NOT NULL DEFAULT false,
  last_inbound_at timestamptz,
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, customer_id)
);

-- Registro de todos los mensajes de WhatsApp (entrada y salida), en modo real y simulado.
CREATE TABLE messages (
  id            serial PRIMARY KEY,
  business_id   integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id   integer REFERENCES customers(id) ON DELETE CASCADE,
  phone         text NOT NULL,
  direction     text NOT NULL,          -- in | out
  author        text NOT NULL DEFAULT 'bot', -- customer | bot | business | system
  kind          text NOT NULL,          -- text | buttons | list | template | document | reply
  body          text NOT NULL DEFAULT '',
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  wa_message_id text,
  status        text NOT NULL DEFAULT 'sent',
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_conv ON messages (business_id, phone, created_at);

CREATE TABLE activity_log (
  id          serial PRIMARY KEY,
  business_id integer NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  text        text NOT NULL,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_business ON activity_log (business_id, created_at DESC);

CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
