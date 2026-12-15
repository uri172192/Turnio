import { createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";

export const COOKIE = "turnio_session";
export const MAX_AGE = 60 * 60 * 24 * 30; // 30 días

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s && process.env.NODE_ENV === "production") throw new Error("Falta SESSION_SECRET");
  return s || "dev-secret-cambia-esto";
}

function sign(v: string) {
  return createHmac("sha256", secret()).update(v).digest("base64url");
}

export function makeToken(userId: number, ttl = MAX_AGE) {
  const v = `${userId}.${Math.floor(Date.now() / 1000) + ttl}`;
  return `${v}.${sign(v)}`;
}

export function readToken(token: string | undefined): number | null {
  if (!token) return null;
  const [uid, exp, sig] = token.split(".");
  if (!uid || !exp || !sig) return null;
  const good = sign(`${uid}.${exp}`);
  if (good.length !== sig.length || !timingSafeEqual(Buffer.from(good), Buffer.from(sig))) return null;
  if (Number(exp) < Date.now() / 1000) return null;
  return Number(uid);
}

export async function hashPassword(p: string) {
  return bcrypt.hash(p, 10);
}
export async function checkPassword(p: string, hash: string) {
  return bcrypt.compare(p, hash);
}

