import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Admin Menova AI tracking dashboard data. Service-role only, after
 *  admin session check. Reads public.ai_events (RLS locked).
 *  Query: ?q=search&kind=chat|image|error|all */
function svc() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

interface Row {
  id: string;
  user_id: string | null;
  user_email: string | null;
  kind: string;
  prompt: string | null;
  provider: string | null;
  success: boolean;
  error: string | null;
  latency_ms: number | null;
  created_at: string;
}

export async function GET(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sb = svc();
  if (!sb) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not set in Vercel — AI tracking cannot read events yet." }, { status: 503 });

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
  const kind = url.searchParams.get("kind") || "all";

  // Pull a bounded recent window and aggregate in memory; fine at
  // Menova's scale and avoids extra RPCs.
  const { data, error } = await sb
    .from("ai_events")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(2000);
  if (error) return NextResponse.json({ error: "AI events table not ready. " + error.message }, { status: 503 });
  const rows = (data ?? []) as Row[];

  const dhakaDay = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(d);
  const today = dhakaDay(new Date());
  const isToday = (r: Row) => dhakaDay(new Date(r.created_at)) === today;

  const count = (list: Row[], k: string) => list.filter((r) => r.kind === k).length;
  const todayRows = rows.filter(isToday);
  const uniqueUsers = new Set(rows.map((r) => r.user_id || r.user_email).filter(Boolean)).size;
  const uniqueToday = new Set(todayRows.map((r) => r.user_id || r.user_email).filter(Boolean)).size;
  const latencies = rows.map((r) => r.latency_ms).filter((n): n is number => typeof n === "number");
  const avgLatency = latencies.length
    ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
    : null;

  // Last 7 days (Dhaka) activity for a mini chart.
  const days: { day: string; messages: number; images: number; errors: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = dhakaDay(new Date(Date.now() - i * 86400000));
    const list = rows.filter((r) => dhakaDay(new Date(r.created_at)) === d);
    days.push({ day: d, messages: count(list, "chat"), images: count(list, "image"), errors: count(list, "error") });
  }

  const byUser = new Map<string, { email: string; total: number; messages: number; images: number; errors: number; lastAt: string }>();
  for (const r of rows) {
    const key = r.user_email || r.user_id || "unknown";
    const u = byUser.get(key) ?? { email: r.user_email || key, total: 0, messages: 0, images: 0, errors: 0, lastAt: r.created_at };
    u.total++;
    if (r.kind === "chat") u.messages++;
    if (r.kind === "image") u.images++;
    if (r.kind === "error") u.errors++;
    if (r.created_at > u.lastAt) u.lastAt = r.created_at;
    byUser.set(key, u);
  }
  const topUsers = [...byUser.values()].sort((a, b) => b.total - a.total).slice(0, 10);

  const ql = q.toLowerCase();
  const events = rows
    .filter((r) => kind === "all" || r.kind === kind)
    .filter((r) => !ql || (r.prompt || "").toLowerCase().includes(ql) || (r.user_email || "").toLowerCase().includes(ql) || (r.error || "").toLowerCase().includes(ql))
    .slice(0, 100);

  // Global self-learning knowledge (internet facts learned from web
  // grounding) with validation state: confidence, verified /
  // unverified / conflicted separation, corroboration, feedback.
  // Best-effort: table/columns may not exist on old databases.
  let knowledge: {
    count: number; fresh: number; verified: number; unverified: number;
    conflicted: number; avgConfidence: number | null; recent: unknown[];
    feedback: { up: number; down: number; corrections: number; recent: unknown[] };
  } = { count: 0, fresh: 0, verified: 0, unverified: 0, conflicted: 0, avgConfidence: null, recent: [], feedback: { up: 0, down: 0, corrections: 0, recent: [] } };
  try {
    const cols = "id,topic,fact,source,source_url,learned_at,expires_at,hit_count,confidence,status,corroboration_count,conflict_note,feedback_score,last_validated_at";
    let res = await sb.from("ai_knowledge").select(cols, { count: "exact" })
      .order("learned_at", { ascending: false }).limit(200);
    if (res.error) {
      res = await sb.from("ai_knowledge")
        .select("id,topic,fact,source,source_url,learned_at,expires_at,hit_count", { count: "exact" })
        .order("learned_at", { ascending: false }).limit(200) as typeof res;
    }
    const kRows = (res.data ?? []) as Record<string, unknown>[];
    const now = Date.now();
    const confs = kRows.map((r) => r.confidence).filter((n): n is number => typeof n === "number");
    knowledge = {
      ...knowledge,
      count: res.count ?? kRows.length,
      fresh: kRows.filter((r) => new Date(r.expires_at as string).getTime() > now && (!r.status || r.status === "verified")).length,
      verified: kRows.filter((r) => !r.status || r.status === "verified").length,
      unverified: kRows.filter((r) => r.status === "unverified").length,
      conflicted: kRows.filter((r) => r.status === "conflicted").length,
      avgConfidence: confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : null,
      recent: kRows.slice(0, 20),
    };
    const fb = await sb.from("ai_feedback")
      .select("id,user_email,rating,prompt,correction,status,created_at")
      .order("created_at", { ascending: false }).limit(200);
    if (!fb.error && fb.data) {
      knowledge.feedback = {
        up: fb.data.filter((r) => r.rating === 1).length,
        down: fb.data.filter((r) => r.rating === -1).length,
        corrections: fb.data.filter((r) => r.correction).length,
        recent: fb.data.slice(0, 10),
      };
    }
  } catch { /* keep zeros */ }

  return NextResponse.json({
    knowledge,
    stats: {
      todayMessages: count(todayRows, "chat"),
      todayImages: count(todayRows, "image"),
      todayErrors: count(todayRows, "error"),
      todayUsers: uniqueToday,
      totalMessages: count(rows, "chat"),
      totalImages: count(rows, "image"),
      totalErrors: count(rows, "error"),
      totalUsers: uniqueUsers,
      avgLatencyMs: avgLatency,
      window: rows.length,
    },
    days,
    topUsers,
    recentErrors: rows.filter((r) => r.kind === "error" || !r.success).slice(0, 10),
    events,
  });
}
