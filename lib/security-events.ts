import { createClient } from "@supabase/supabase-js";

/** Menova AI security event log (Admin-visible, RLS locked,
 *  service-role only). Records auth failures, rate limits,
 *  prompt-injection / poisoning attempts, private-data rejection,
 *  deletion outcomes and admin-access denials.
 *  NEVER stores raw prompt / poisoned / private text: callers pass a
 *  reason + hash/count metadata only. Best-effort: logging must
 *  never break a user request. */

export type SecuritySeverity = "low" | "medium" | "high";

export interface SecurityEventInput {
  eventType: string; // auth_failure | rate_limited | prompt_injection | poisoning_rejected | private_data_rejected | deletion | admin_denied | bad_image | benchmark
  severity?: SecuritySeverity;
  userId?: string | null;
  userEmail?: string | null;
  route?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
}

const clip = (v: string | null | undefined, n: number) =>
  v ? v.replace(/\s+/g, " ").trim().slice(0, n) : null;

/** Stable non-reversible fingerprint for correlating repeated
 *  attempts without storing the attempted text itself. */
export function securityHash(text: string): string {
  let h = 0x811c9dc5;
  const t = (text || "").slice(0, 2000);
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export async function logSecurityEvent(e: SecurityEventInput): Promise<boolean> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return false;
    const sb = createClient(url, key, { auth: { persistSession: false } });
    const { error } = await sb.from("security_events").insert({
      event_type: clip(e.eventType, 60) || "security",
      severity: e.severity || "medium",
      user_id: e.userId || null,
      user_email: clip(e.userEmail, 200),
      route: clip(e.route, 120),
      reason: clip(e.reason, 300),
      metadata: e.metadata ?? null,
    });
    if (error) { console.error("[menova-ai] security_events insert failed", error.message); return false; }
    return true;
  } catch (err) {
    console.error("[menova-ai] security_events error", String(err).slice(0, 200));
    return false;
  }
}
