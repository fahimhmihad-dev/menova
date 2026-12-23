import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdmin } from "@/lib/auth";
import {
  AUTO_APPROVE_CONFIDENCE, QUARANTINE_CONFIDENCE, SOURCE_REGISTRY,
} from "@/lib/learning-policy";
import { logSecurityEvent } from "@/lib/security-events";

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
  if (!(await isAdmin())) {
    void logSecurityEvent({
      eventType: "admin_denied", severity: "high", route: "/api/admin/ai",
      reason: "admin AI dashboard accessed without admin session",
    });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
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
    quarantined: number; conflicted: number; avgConfidence: number | null; recent: unknown[];
    feedback: { up: number; down: number; corrections: number; recent: unknown[] };
  } = { count: 0, fresh: 0, verified: 0, unverified: 0, quarantined: 0, conflicted: 0, avgConfidence: null, recent: [], feedback: { up: 0, down: 0, corrections: 0, recent: [] } };
  // Learning Control Center: gate thresholds, hybrid stores
  // (shared auto-approved vs private per-user memory), source
  // registry credibility, learning_events audit counts, modules.
  const learning: {
    thresholds: { autoApprove: number; quarantine: number };
    counts: {
      autoApproved: number; quarantined: number; rejected: number;
      conflicted: number; unverified: number; sharedTotal: number;
      privateMemories: number; privateMemoryUsers: number;
      events: number; eventsToday: number; promotions: number;
      demotions: number; corroborations: number; feedback: number;
    };
    sources: { name: string; kind: string; credibility: number; tier: string; note: string; facts: number; events: number }[];
    modules: { name: string; status: string; detail: string }[];
    recentEvents: unknown[];
  } = {
    thresholds: { autoApprove: AUTO_APPROVE_CONFIDENCE, quarantine: QUARANTINE_CONFIDENCE },
    counts: {
      autoApproved: 0, quarantined: 0, rejected: 0, conflicted: 0,
      unverified: 0, sharedTotal: 0, privateMemories: 0,
      privateMemoryUsers: 0, events: 0, eventsToday: 0,
      promotions: 0, demotions: 0, corroborations: 0, feedback: 0,
    },
    sources: SOURCE_REGISTRY.map((src) => ({ ...src, facts: 0, events: 0 })),
    modules: [], recentEvents: [],
  };
  try {
    const cols = "id,topic,fact,source,source_url,source_title,source_published_at,retrieved_at,corroborating_sources,learned_at,expires_at,hit_count,confidence,status,corroboration_count,conflict_note,feedback_score,last_validated_at";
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
      fresh: kRows.filter((r) => new Date(r.expires_at as string).getTime() > now && r.status === "verified" && typeof r.confidence === "number" && (r.confidence as number) >= AUTO_APPROVE_CONFIDENCE).length,
      verified: kRows.filter((r) => r.status === "verified" && typeof r.confidence === "number" && (r.confidence as number) >= AUTO_APPROVE_CONFIDENCE).length,
      quarantined: kRows.filter((r) => r.status === "quarantined").length,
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
    learning.counts.sharedTotal = knowledge.count;
    learning.counts.autoApproved = knowledge.verified;
    learning.counts.quarantined = knowledge.quarantined;
    learning.counts.conflicted = knowledge.conflicted;
    learning.counts.unverified = knowledge.unverified;
    learning.counts.feedback = knowledge.feedback.up + knowledge.feedback.down;
    for (const src of learning.sources)
      src.facts = kRows.filter((r) => r.source === src.name).length;
    // Private per-user memory (hybrid store): counts only, never text.
    const mem = await sb.from("ai_memories").select("user_id", { count: "exact" }).limit(5000);
    if (!mem.error && mem.data) {
      learning.counts.privateMemories = mem.count ?? mem.data.length;
      learning.counts.privateMemoryUsers = new Set(mem.data.map((r) => r.user_id)).size;
    }
    // learning_events audit log (best-effort on pre-migration DBs).
    const ev = await sb.from("learning_events")
      .select("id,event_type,decision,topic,source,confidence,status,reason,created_at", { count: "exact" })
      .order("created_at", { ascending: false }).limit(500);
    if (!ev.error && ev.data) {
      learning.counts.events = ev.count ?? ev.data.length;
      learning.counts.eventsToday = ev.data.filter((r) => dhakaDay(new Date(r.created_at)) === today).length;
      learning.counts.rejected = ev.data.filter((r) => r.decision === "rejected").length;
      learning.counts.promotions = ev.data.filter((r) => r.decision === "promoted").length;
      learning.counts.demotions = ev.data.filter((r) => r.decision === "demoted").length;
      learning.counts.corroborations = ev.data.filter((r) => r.event_type === "corroboration").length;
      learning.recentEvents = ev.data.slice(0, 15);
      for (const src of learning.sources)
        src.events = ev.data.filter((r) => r.source === src.name).length;
    }
  } catch { /* keep zeros */ }
  // Deletion audit log + vector/cache deletion confirmation.
  // Retrieval reads ai_memories/ai_knowledge directly (no separate
  // vector DB), so memory rows deleted + counts verified zero =
  // search index cleared. Client cache (chats/library/IndexedDB
  // images) is wiped on the user's device after the server signal;
  // the audit step records that signal. Best-effort on old DBs.
  interface DeletionStep { step: string; ok: boolean; detail: string }
  const deletions: {
    available: boolean;
    counts: {
      total: number; completed: number; failed: number; verified: number;
      today: number; allScope: number; memoryScope: number;
      cacheConfirmed: number; trainingExclusions: number;
    };
    recent: {
      id: string; user_email: string | null; scope: string;
      requested_via: string; status: string; verified: boolean;
      counts_before: Record<string, number | null> | null;
      counts_after: Record<string, number | null> | null;
      steps: DeletionStep[] | null;
      created_at: string; completed_at: string | null;
      vectorIndex: string; clientCache: string;
    }[];
  } = {
    available: false,
    counts: { total: 0, completed: 0, failed: 0, verified: 0, today: 0, allScope: 0, memoryScope: 0, cacheConfirmed: 0, trainingExclusions: 0 },
    recent: [],
  };
  try {
    const del = await sb.from("deletion_audit_log")
      .select("id,user_email,scope,requested_via,status,verified,counts_before,counts_after,steps,created_at,completed_at", { count: "exact" })
      .order("created_at", { ascending: false }).limit(50);
    if (!del.error && del.data) {
      deletions.available = true;
      deletions.counts.total = del.count ?? del.data.length;
      deletions.counts.completed = del.data.filter((r) => r.status === "completed").length;
      deletions.counts.failed = del.data.filter((r) => r.status !== "completed").length;
      deletions.counts.verified = del.data.filter((r) => r.verified).length;
      deletions.counts.today = del.data.filter((r) => dhakaDay(new Date(r.created_at)) === today).length;
      deletions.counts.allScope = del.data.filter((r) => r.scope === "all").length;
      deletions.counts.memoryScope = del.data.filter((r) => r.scope === "memory" || r.scope === "memory_item").length;
      deletions.recent = del.data.map((r) => {
        const steps = (Array.isArray(r.steps) ? r.steps : []) as DeletionStep[];
        const stepOk = (name: string) => steps.find((s) => s.step === name)?.ok;
        const after = (r.counts_after ?? {}) as Record<string, number | null>;
        const zeroVerified = r.verified && Object.values(after).every((n) => n === 0);
        const vectorIndex = zeroVerified && (stepOk("personal_memory_delete") || stepOk("vector_index_cache_clear") || stepOk("verify_absent"))
          ? "confirmed" : r.verified ? "partial" : "failed";
        // Client cache counts as confirmed ONLY when the device
        // actually wiped it and reported back
        // (client_cache_clear_confirmation). The server signal
        // alone (new or legacy step name) is "pending", never
        // confirmed.
        const clientCache = r.scope !== "all"
          ? "not_applicable"
          : stepOk("client_cache_clear_confirmation") && r.verified ? "confirmed"
          : stepOk("client_cache_clear_signal") || stepOk("client_cache_clear") ? "pending_confirmation"
          : "failed";
        if (clientCache === "confirmed") deletions.counts.cacheConfirmed++;
        return { ...r, steps, vectorIndex, clientCache };
      });
    }
    const ex = await sb.from("ai_training_exclusions")
      .select("user_id", { count: "exact", head: true });
    if (!ex.error) deletions.counts.trainingExclusions = ex.count ?? 0;
  } catch { /* keep unavailable */ }
  // Automated benchmark: latest persisted run (pass/fail + evidence).
  let benchmark: {
    available: boolean; latest: {
      id: string; passed: number; total: number; score: number;
      duration_ms: number | null; created_at: string;
      results: { id: string; name: string; pass: boolean; evidence: string; durationMs: number }[];
    } | null; runs: number;
  } = { available: false, latest: null, runs: 0 };
  try {
    const bm = await sb.from("benchmark_runs")
      .select("id,passed,total,score,results,duration_ms,created_at", { count: "exact" })
      .order("created_at", { ascending: false }).limit(1);
    if (!bm.error) {
      benchmark = {
        available: true, runs: bm.count ?? bm.data?.length ?? 0,
        latest: bm.data?.[0] ? { ...bm.data[0], results: Array.isArray(bm.data[0].results) ? bm.data[0].results : [] } : null,
      };
    }
  } catch { /* keep unavailable */ }
  // Security event log: auth failures, injection/poisoning attempts,
  // rate limits, deletions, admin denials (hash/reason only).
  let security: {
    available: boolean;
    counts: { total: number; today: number; high: number; medium: number; low: number; byType: Record<string, number> };
    recent: { id: string; event_type: string; severity: string; user_email: string | null; route: string | null; reason: string | null; created_at: string }[];
  } = { available: false, counts: { total: 0, today: 0, high: 0, medium: 0, low: 0, byType: {} }, recent: [] };
  try {
    const sec = await sb.from("security_events")
      .select("id,event_type,severity,user_email,route,reason,created_at", { count: "exact" })
      .order("created_at", { ascending: false }).limit(500);
    if (!sec.error && sec.data) {
      const byType: Record<string, number> = {};
      for (const r of sec.data) byType[r.event_type] = (byType[r.event_type] ?? 0) + 1;
      security = {
        available: true,
        counts: {
          total: sec.count ?? sec.data.length,
          today: sec.data.filter((r) => dhakaDay(new Date(r.created_at)) === today).length,
          high: sec.data.filter((r) => r.severity === "high").length,
          medium: sec.data.filter((r) => r.severity === "medium").length,
          low: sec.data.filter((r) => r.severity === "low").length,
          byType,
        },
        recent: sec.data.slice(0, 20),
      };
    }
  } catch { /* keep unavailable */ }
  learning.modules = [
    { name: "🌐 Shared verified knowledge", status: "on", detail: `${learning.counts.autoApproved} auto-approved fact(s) at >=${AUTO_APPROVE_CONFIDENCE}% — injected for all users` },
    { name: "🔒 Private per-user memory", status: "on", detail: `${learning.counts.privateMemories} memories across ${learning.counts.privateMemoryUsers} account(s) — never shared or promoted` },
    { name: "🚦 Confidence gate", status: "on", detail: `>=${AUTO_APPROVE_CONFIDENCE} auto-approve · ${QUARANTINE_CONFIDENCE}-${AUTO_APPROVE_CONFIDENCE - 1} quarantine · <${QUARANTINE_CONFIDENCE} reject` },
    { name: "🧪 Quarantine", status: "on", detail: `${learning.counts.quarantined} fact(s) held for corroboration — stored, never injected` },
    { name: "📰 Source registry", status: "on", detail: `${SOURCE_REGISTRY.length} registered sources with credibility scores; unregistered sources are rejected` },
    { name: "🧾 Learning events log", status: "on", detail: `${learning.counts.events} audited decision(s), ${learning.counts.eventsToday} today (${learning.counts.rejected} rejected in window)` },
    { name: "👍👎 Feedback learning", status: "on", detail: `${learning.counts.feedback} rating(s); corrections score 30 and are rejected from shared knowledge` },
    { name: "🛡️ Poisoning / privacy guard", status: "on", detail: "Instruction-like and private text is rejected and never stored as knowledge" },
    { name: "🧠 Model weight training", status: "off", detail: "Off by design — learning is retrieval + memory only, weights are never trained on user/web data" },
    { name: "🌐 Internet research citations", status: "on", detail: "Every learned fact stores source title, URL, published + retrieved dates and corroborating sources; citations shown under chat replies and in Admin" },
    { name: "🤝 Multi-source corroboration", status: "on", detail: `${learning.counts.corroborations} corroboration event(s) in window; independent agreeing sources merge (+4 confidence each) and can lift quarantine over the gate` },
    { name: "🧪 Automated benchmark", status: benchmark.available ? "on" : "off", detail: benchmark.latest ? `Latest run ${benchmark.latest.passed}/${benchmark.latest.total} passed (score ${benchmark.latest.score}) · ${benchmark.runs} run(s) stored` : benchmark.available ? "No run yet — press Run benchmark below" : "benchmark_runs table not reachable yet" },
    { name: "🛡️ Security event log", status: security.available ? "on" : "off", detail: security.available ? `${security.counts.total} event(s) · ${security.counts.today} today · ${security.counts.high} high severity in window` : "security_events table not reachable yet" },
    { name: "🗑️ Deletion audit log", status: deletions.available ? "on" : "off", detail: deletions.available ? `${deletions.counts.total} deletion(s) audited · ${deletions.counts.verified} verified · ${deletions.counts.cacheConfirmed} vector/cache confirmed · ${deletions.counts.trainingExclusions} training exclusion(s)` : "deletion_audit_log table not reachable yet" },
  ];

  return NextResponse.json({
    knowledge,
    learning,
    deletions,
    benchmark,
    security,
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
