import { createClient } from "@supabase/supabase-js";

/** Menova AI usage tracking for the Admin dashboard.
 *  Events land in public.ai_events (RLS locked); only the service-role
 *  key can write/read them. Provider is recorded neutrally as
 *  "primary" | "fallback" | "none" — never a brand name. Prompts are
 *  truncated to 500 chars. Logging must never break a user request,
 *  so every failure is swallowed. */
export interface AiEvent {
  userId?: string;
  userEmail?: string;
  kind: "chat" | "image" | "error";
  prompt?: string;
  provider?: string;
  success: boolean;
  error?: string;
  latencyMs?: number;
}

export async function logAiEvent(e: AiEvent): Promise<void> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return;
    const sb = createClient(url, key, { auth: { persistSession: false } });
    await sb.from("ai_events").insert({
      user_id: e.userId || null,
      user_email: (e.userEmail || "").slice(0, 200) || null,
      kind: e.kind,
      prompt: (e.prompt || "").slice(0, 500) || null,
      provider: e.provider || "none",
      success: e.success,
      error: (e.error || "").slice(0, 300) || null,
      latency_ms: typeof e.latencyMs === "number" ? Math.round(e.latencyMs) : null,
    });
  } catch {
    // Tracking is best-effort only.
  }
}
