import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { users, businesses } from "./db/schema";
import { COOKIE, MAX_AGE, makeToken, readToken } from "./auth-core";
export { hashPassword, checkPassword } from "./auth-core";

export async function startSession(userId: number) {
  (await cookies()).set(COOKIE, makeToken(userId), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: MAX_AGE,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser() {
  const uid = readToken((await cookies()).get(COOKIE)?.value);
  if (!uid) return null;
  const [row] = await db.select({ user: users, business: businesses }).from(users).innerJoin(businesses, eq(businesses.id, users.businessId)).where(eq(users.id, uid));
  return row ?? null;
}

/** Para páginas y acciones del panel: exige sesión y devuelve usuario y negocio. */
export async function requireUser(opts: { allowNotOnboarded?: boolean } = {}) {
  const s = await currentUser();
  if (!s) redirect("/login");
  if (!opts.allowNotOnboarded && !s.business.onboarded) redirect("/alta");
  return s;
}
