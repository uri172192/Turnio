import { pgTable, serial, text, integer, boolean, timestamp, jsonb, time, date } from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export type BusinessSettings = {
  reminderFirstEnabled: boolean;
  reminderFirstHours: number; // 24
  reminderSecondEnabled: boolean;
  reminderSecondHours: number; // 2
  quietStart: number; // 9  (hora local)
  quietEnd: number; // 21
  quietFallbackHour: number; // 20: si toca fuera de horario, se adelanta a esta hora
  riskMinutes: number; // 60: sin confirmar a esta distancia = «riesgo»
  cancelLimitHours: number; // 2
  waitlistEnabled: boolean;
  waitlistOfferMinutes: number; // 15
  waitlistOfferMinutesUrgent: number; // 5 (hueco en < 3 h)
  waitlistReleaseMinutes: number; // 60
  noShowFlagThreshold: number; // 2
  minNoticeMinutes: number; // antelación mínima para reservar
  slotStepMinutes: number; // 15
  maxDaysAhead: number; // 60
  humanPauseHours: number; // 12
  welcomeText: string;
};

export const defaultSettings: BusinessSettings = {
  reminderFirstEnabled: true,
  reminderFirstHours: 24,
  reminderSecondEnabled: true,
  reminderSecondHours: 2,
  quietStart: 9,
  quietEnd: 21,
  quietFallbackHour: 20,
  riskMinutes: 60,
  cancelLimitHours: 2,
  waitlistEnabled: true,
  waitlistOfferMinutes: 15,
  waitlistOfferMinutesUrgent: 5,
  waitlistReleaseMinutes: 60,
  noShowFlagThreshold: 2,
  minNoticeMinutes: 60,
  slotStepMinutes: 15,
  maxDaysAhead: 60,
  humanPauseHours: 12,
  welcomeText: "",
};

export const businesses = pgTable("businesses", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  sector: text("sector").notNull().default("peluqueria"),
  address: text("address").notNull().default(""),
  mapsUrl: text("maps_url").notNull().default(""),
  contactPhone: text("contact_phone").notNull().default(""),
  timezone: text("timezone").notNull().default("Europe/Madrid"),
  waDisplayPhone: text("wa_display_phone").notNull().default(""),
  waPhoneNumberId: text("wa_phone_number_id"),
  waWabaId: text("wa_waba_id"),
  waAccessToken: text("wa_access_token"),
  plan: text("plan").notNull().default("trial"),
  trialEndsAt: ts("trial_ends_at").notNull().defaultNow(),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  subscriptionStatus: text("subscription_status"),
  settings: jsonb("settings").$type<Partial<BusinessSettings>>().notNull().default({}),
  onboarded: boolean("onboarded").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  passwordHash: text("password_hash").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const staff = pgTable("staff", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  name: text("name").notNull(),
  color: text("color").notNull().default("#0E5A5F"),
  serviceIds: integer("service_ids").array().notNull().default([]),
  active: boolean("active").notNull().default(true),
  sort: integer("sort").notNull().default(0),
});

export const services = pgTable("services", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  name: text("name").notNull(),
  durationMin: integer("duration_min").notNull(),
  priceCents: integer("price_cents").notNull().default(0),
  bufferMin: integer("buffer_min").notNull().default(0),
  active: boolean("active").notNull().default(true),
  sort: integer("sort").notNull().default(0),
});

export const workingHours = pgTable("working_hours", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  staffId: integer("staff_id").notNull(),
  weekday: integer("weekday").notNull(),
  startTime: time("start_time").notNull(),
  endTime: time("end_time").notNull(),
});

export const timeOff = pgTable("time_off", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  staffId: integer("staff_id"),
  startAt: ts("start_at").notNull(),
  endAt: ts("end_at").notNull(),
  reason: text("reason").notNull().default(""),
});

export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  phone: text("phone").notNull(),
  name: text("name").notNull().default(""),
  consentAt: ts("consent_at"),
  noShowCount: integer("no_show_count").notNull().default(0),
  notes: text("notes").notNull().default(""),
  blocked: boolean("blocked").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export type AppointmentStatus = "pending" | "confirmed" | "cancelled" | "attended" | "no_show";

export const appointments = pgTable("appointments", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  customerId: integer("customer_id").notNull(),
  staffId: integer("staff_id").notNull(),
  serviceId: integer("service_id").notNull(),
  startAt: ts("start_at").notNull(),
  endAt: ts("end_at").notNull(),
  status: text("status").$type<AppointmentStatus>().notNull().default("pending"),
  source: text("source").$type<"whatsapp" | "manual" | "waitlist">().notNull().default("whatsapp"),
  priceCents: integer("price_cents").notNull().default(0),
  cancelledAt: ts("cancelled_at"),
  cancelledBy: text("cancelled_by"),
  confirmedAt: ts("confirmed_at"),
  rescheduledFrom: integer("rescheduled_from"),
  icsToken: text("ics_token").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const reminders = pgTable("reminders", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  appointmentId: integer("appointment_id").notNull(),
  kind: text("kind").$type<"first" | "second">().notNull(),
  scheduledAt: ts("scheduled_at").notNull(),
  status: text("status").$type<"scheduled" | "sent" | "skipped" | "cancelled" | "failed">().notNull().default("scheduled"),
  sentAt: ts("sent_at"),
  waMessageId: text("wa_message_id"),
  deliveryStatus: text("delivery_status"),
  error: text("error"),
});

export const freedSlots = pgTable("freed_slots", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  staffId: integer("staff_id").notNull(),
  startAt: ts("start_at").notNull(),
  endAt: ts("end_at").notNull(),
  sourceAppointmentId: integer("source_appointment_id"),
  status: text("status").$type<"offering" | "filled" | "released">().notNull().default("offering"),
  releaseAt: ts("release_at").notNull(),
  filledAppointmentId: integer("filled_appointment_id"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const waitlistEntries = pgTable("waitlist_entries", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  customerId: integer("customer_id").notNull(),
  serviceId: integer("service_id").notNull(),
  staffId: integer("staff_id"),
  date: date("date", { mode: "string" }).notNull(),
  partOfDay: text("part_of_day").$type<"morning" | "afternoon" | "any">().notNull().default("any"),
  status: text("status").$type<"waiting" | "offered" | "accepted" | "expired" | "removed">().notNull().default("waiting"),
  offerSlotId: integer("offer_slot_id"),
  offerExpiresAt: ts("offer_expires_at"),
  declinedSlotIds: integer("declined_slot_ids").array().notNull().default([]),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const conversations = pgTable("conversations", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  customerId: integer("customer_id").notNull(),
  step: text("step").notNull().default("idle"),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  pausedUntil: ts("paused_until"),
  needsHuman: boolean("needs_human").notNull().default(false),
  lastInboundAt: ts("last_inbound_at"),
  lastActivityAt: ts("last_activity_at").notNull().defaultNow(),
});

export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  customerId: integer("customer_id"),
  phone: text("phone").notNull(),
  direction: text("direction").$type<"in" | "out">().notNull(),
  author: text("author").$type<"customer" | "bot" | "business" | "system">().notNull().default("bot"),
  kind: text("kind").notNull(),
  body: text("body").notNull().default(""),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  waMessageId: text("wa_message_id"),
  status: text("status").notNull().default("sent"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const activityLog = pgTable("activity_log", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  kind: text("kind").notNull(),
  text: text("text").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export type Business = typeof businesses.$inferSelect;
export type Staff = typeof staff.$inferSelect;
export type Service = typeof services.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Appointment = typeof appointments.$inferSelect;
export type WaitlistEntry = typeof waitlistEntries.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
export type FreedSlot = typeof freedSlots.$inferSelect;
