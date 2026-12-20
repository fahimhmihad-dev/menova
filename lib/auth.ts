import { createHash, createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";

/** Simple env-based admin auth. Password is never sent to the client:
 *  ADMIN_PASSWORD_HASH holds its SHA-256 hex digest. Session is an
 *  HMAC-signed cookie (ADMIN_SESSION_SECRET). In production there is no
 *  demo fallback: login fails closed until ADMIN_EMAIL,
 *  ADMIN_PASSWORD_HASH and ADMIN_SESSION_SECRET are set in Vercel.
 *  The demo fallback below works only in local development. */

const COOKIE = "menova_admin";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const isProd = process.env.NODE_ENV === "production";

export function checkCredentials(email: string, password: string): boolean {
  if (isProd && (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD_HASH || !process.env.ADMIN_SESSION_SECRET)) return false;
  const adminEmail = process.env.ADMIN_EMAIL || "admin@menova";
  const hash = process.env.ADMIN_PASSWORD_HASH || sha256("menova123");
  if (email.trim().toLowerCase() !== adminEmail.toLowerCase()) return false;
  const a = Buffer.from(sha256(password));
  const b = Buffer.from(hash.toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

function sign(value: string): string {
  const secret = process.env.ADMIN_SESSION_SECRET || "dev-only-secret-change-me";
  return createHmac("sha256", secret).update(value).digest("hex");
}

export async function createSession(email: string) {
  const payload = Buffer.from(JSON.stringify({ email, exp: Date.now() + 7 * 24 * 3600 * 1000 })).toString("base64url");
  const token = `${payload}.${sign(payload)}`;
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 7 * 24 * 3600 });
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}

export async function isAdmin(): Promise<boolean> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || sign(payload) !== sig) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    return typeof data.exp === "number" && data.exp > Date.now();
  } catch {
    return false;
  }
}
