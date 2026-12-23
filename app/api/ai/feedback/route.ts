import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { recordFeedback } from "@/lib/ai-knowledge";
import { logAiEvent } from "@/lib/ai-events";

export const dynamic = "force-dynamic";

/** Menova AI feedback learning: thumbs up/down (+ optional correction)
 *  from a signed-in user. Adjusts learned-fact confidence; corrections
 *  are stored unverified until a trusted source corroborates them. */
export async function POST(req: Request) {
  const startedAt = Date.now();
  const token = (req.headers.get("authorization") || "").replace(/^bearer\s+/i, "").trim();
  const sb = getSupabase();
  let userId = "", userEmail = "";
  if (token && sb) {
    try {
      const { data, error } = await sb.auth.getUser(token);
      if (!error && data?.user?.id) { userId = data.user.id; userEmail = data.user.email || ""; }
    } catch { /* unauthenticated */ }
  }
  if (!userId) return NextResponse.json({ error: "login_required" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as {
    rating?: number; prompt?: string; reply?: string; correction?: string;
  };
  const rating = b.rating === 1 ? 1 : b.rating === -1 ? -1 : 0;
  if (!rating) return NextResponse.json({ error: "rating must be 1 or -1" }, { status: 400 });
  const ok = await recordFeedback({
    userId, userEmail, rating,
    prompt: (b.prompt || "").toString().slice(0, 500),
    reply: (b.reply || "").toString().slice(0, 1000),
    correction: (b.correction || "").toString().slice(0, 500),
  });
  await logAiEvent({ userId, userEmail, kind: "chat", prompt: (b.prompt || "").toString().slice(0, 200), provider: "primary", success: ok, error: `feedback ${rating > 0 ? "up" : "down"}${b.correction ? " + correction (unverified)" : ""}`, latencyMs: Date.now() - startedAt });
  return NextResponse.json({ ok });
}
