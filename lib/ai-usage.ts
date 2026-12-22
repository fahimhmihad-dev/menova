import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Menova AI daily quota tracking.
 *  The free daily allowance is 500 requests/day.
 *  We count every successful Menova AI request in Supabase
 *  (public.ai_usage, one row per day) so the UI can show a live
 *  "Ajker quota: X/500 baki" bar. This is OUR tracked estimate — Google's
 *  own counter is the real limit and may differ slightly (e.g. Support
 *  chatbot requests use the same API key but are not counted here).
 *  Fails gracefully: if the table/env is missing we fall back to an
 *  in-memory counter for this server instance and mark tracked=false. */

export const AI_DAILY_LIMIT = Number.MAX_SAFE_INTEGER;

export interface AiQuota {
  unlimited: true;
  limit: number;
  used: number;
  remaining: number;
  /** ISO time when the counter resets (next midnight, Asia/Dhaka). */
  resetAt: string;
  /** true when the count comes from Supabase (shared across instances). */
  tracked: boolean;
}

/** Current calendar day in Asia/Dhaka as YYYY-MM-DD. */
export function dhakaDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function resetAtIso(day: string): string {
  // Next Dhaka midnight = day+1 00:00 +06:00.
  const d = new Date(`${day}T00:00:00+06:00`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

function serviceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

// In-memory fallback (per server instance) when Supabase tracking is
// unavailable — keeps the UI honest-ish instead of crashing.
const mem = globalThis as unknown as { __menovaAiUsage?: Map<string, number> };
function memStore(): Map<string, number> {
  if (!mem.__menovaAiUsage) mem.__menovaAiUsage = new Map();
  return mem.__menovaAiUsage;
}

function toQuota(day: string, used: number, tracked: boolean): AiQuota {
  const u = Math.max(0, used);
  return {
    unlimited: true,
    limit: AI_DAILY_LIMIT,
    used: u,
    remaining: AI_DAILY_LIMIT,
    resetAt: resetAtIso(day),
    tracked,
  };
}

export async function getAiQuota(): Promise<AiQuota> {
  const day = dhakaDay();
  const sb = serviceClient();
  if (sb) {
    try {
      const { data, error } = await sb
        .from("ai_usage")
        .select("used")
        .eq("day", day)
        .maybeSingle();
      if (!error) return toQuota(day, data?.used ?? 0, true);
    } catch {
      /* fall through to memory */
    }
  }
  return toQuota(day, memStore().get(day) ?? 0, false);
}

/** Count one successful AI request. Returns the updated quota. */
export async function incrementAiUsage(): Promise<AiQuota> {
  const day = dhakaDay();
  const sb = serviceClient();
  if (sb) {
    try {
      const { data, error } = await sb.rpc("increment_ai_usage", { p_day: day });
      if (!error && typeof data === "number") return toQuota(day, data, true);
      // RPC missing (older schema) -> read-modify-write upsert.
      const { data: row, error: readErr } = await sb
        .from("ai_usage")
        .select("used")
        .eq("day", day)
        .maybeSingle();
      if (!readErr) {
        const next = (row?.used ?? 0) + 1;
        const { error: upErr } = await sb
          .from("ai_usage")
          .upsert({ day, used: next, updated_at: new Date().toISOString() });
        if (!upErr) return toQuota(day, next, true);
      }
    } catch {
      /* fall through to memory */
    }
  }
  const store = memStore();
  const next = (store.get(day) ?? 0) + 1;
  store.set(day, next);
  return toQuota(day, next, false);
}

