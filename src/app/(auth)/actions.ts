"use server";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { businesses, users } from "@/lib/db/schema";
import { checkPassword, endSession, hashPassword, startSession } from "@/lib/auth";

export type FormState = { error?: string } | undefined;

export async function login(_: FormState, fd: FormData): Promise<FormState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const [u] = await db.select().from(users).where(eq(users.email, email));
  if (!u || !(await checkPassword(password, u.passwordHash))) return { error: "Email o contraseña incorrectos." };
  await startSession(u.id);
  redirect("/hoy");
}

function slugify(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "negocio";
}

export async function register(_: FormState, fd: FormData): Promise<FormState> {
  const name = String(fd.get("name") ?? "").trim();
  const business = String(fd.get("business") ?? "").trim();
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  if (!business || !email || !name) return { error: "Rellena todos los campos." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Ese email no parece válido." };
  if (password.length < 8) return { error: "La contraseña debe tener al menos 8 caracteres." };
  if (!fd.get("terms")) return { error: "Tienes que aceptar las condiciones y el contrato de encargado del tratamiento." };
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (exists) return { error: "Ya hay una cuenta con ese email. Entra con tu contraseña." };
  const [b] = await db.insert(businesses).values({
    name: business, slug: `${slugify(business)}-${Math.random().toString(36).slice(2, 6)}`,
    trialEndsAt: new Date(Date.now() + 14 * 86400000),
  }).returning();
  const [u] = await db.insert(users).values({ businessId: b.id, email, name, passwordHash: await hashPassword(password) }).returning();
  await startSession(u.id);
  redirect("/alta");
}

export async function logout() {
  await endSession();
  redirect("/login");
}
