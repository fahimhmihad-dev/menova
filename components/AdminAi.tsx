"use client";

import { useCallback, useEffect, useState } from "react";
import { BrandSpinner } from "@/components/BrandLoader";

/** Admin → Menova AI tracking: who searched/asked what, image
 *  generations, errors users hit, top users, 7-day activity. */
interface AiEventRow {
  id: string;
  user_email: string | null;
  kind: string;
  prompt: string | null;
  provider: string | null;
  success: boolean;
  error: string | null;
  latency_ms: number | null;
  created_at: string;
}
interface AiData {
  stats: {
    todayMessages: number; todayImages: number; todayErrors: number; todayUsers: number;
    totalMessages: number; totalImages: number; totalErrors: number; totalUsers: number;
    avgLatencyMs: number | null; window: number;
  };
  days: { day: string; messages: number; images: number; errors: number }[];
  topUsers: { email: string; total: number; messages: number; images: number; errors: number; lastAt: string }[];
  recentErrors: AiEventRow[];
  events: AiEventRow[];
  learning?: {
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
    recentEvents: { id: string; event_type: string; decision: string; topic: string | null; source: string | null; confidence: number | null; status: string | null; reason: string | null; created_at: string }[];
  };
  deletions?: {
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
      steps: { step: string; ok: boolean; detail: string }[] | null;
      created_at: string; completed_at: string | null;
      vectorIndex: string; clientCache: string;
    }[];
  };
  benchmark?: {
    available: boolean; runs: number;
    latest: {
      id: string; passed: number; total: number; score: number;
      duration_ms: number | null; created_at: string;
      results: { id: string; name: string; pass: boolean; evidence: string; durationMs: number }[];
    } | null;
  };
  security?: {
    available: boolean;
    counts: { total: number; today: number; high: number; medium: number; low: number; byType: Record<string, number> };
    recent: { id: string; event_type: string; severity: string; user_email: string | null; route: string | null; reason: string | null; created_at: string }[];
  };
  knowledge?: {
    count: number; fresh: number; verified?: number; unverified?: number;
    quarantined?: number; conflicted?: number; avgConfidence?: number | null;
    recent: { id: string; topic: string; fact: string; source: string; source_url?: string | null; source_title?: string | null; source_published_at?: string | null; retrieved_at?: string | null; corroborating_sources?: { source: string; title: string; url: string | null; publishedAt: string | null; retrievedAt: string; confidence: number }[] | null; learned_at: string; expires_at: string; hit_count: number; confidence?: number | null; status?: string | null; corroboration_count?: number | null; conflict_note?: string | null; feedback_score?: number | null }[];
    feedback?: { up: number; down: number; corrections: number; recent: { id: string; user_email: string | null; rating: number; prompt: string | null; correction: string | null; status: string; created_at: string }[] };
  };
}

const kindLabel = (k: string) => (k === "chat" ? "💬 Chat" : k === "image" ? "🎨 Image" : "⚠️ Error");
const fmtTime = (s: string) =>
  new Date(s).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export default function AdminAi() {
  const [data, setData] = useState<AiData | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [busy, setBusy] = useState(false);
  const [benchBusy, setBenchBusy] = useState(false);
  const [benchMsg, setBenchMsg] = useState("");
  const runBenchmark = async () => {
    setBenchBusy(true); setBenchMsg("");
    try {
      const res = await fetch("/api/admin/ai/benchmark", { method: "POST" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setBenchMsg(d.error || "Benchmark failed to run.");
      else {
        setBenchMsg(`Benchmark finished: ${d.benchmark.passed}/${d.benchmark.total} passed (score ${d.benchmark.score})${d.benchmark.stored ? " — saved" : " — NOT saved (table missing?)"}.`);
        await load(q, kind);
      }
    } catch { setBenchMsg("Benchmark failed to run."); }
    finally { setBenchBusy(false); }
  };

  const load = useCallback(async (search: string, k: string) => {
    setBusy(true); setErr("");
    try {
      const res = await fetch(`/api/admin/ai?q=${encodeURIComponent(search)}&kind=${k}`);
      const d = await res.json();
      if (!res.ok) setErr(d.error || "Could not load AI tracking data.");
      else setData(d);
    } catch { setErr("Could not load AI tracking data."); }
    finally { setBusy(false); }
  }, []);

  useEffect(() => { load("", "all"); }, [load]);

  const s = data?.stats;
  const maxDay = Math.max(1, ...(data?.days ?? []).map((d) => d.messages + d.images + d.errors));

  return (
    <div className="adminCard">
      <h2>Menova AI tracking</h2>
      <p style={{ color: "var(--gray)" }}>
        What users ask Menova AI, image generations, and errors they hit. Times are Bangladesh time.
        {s ? ` Showing the latest ${s.window} events.` : ""}
      </p>
      {err && <p className="err">{err}</p>}
      {!data && !err && <p><BrandSpinner /> Loading…</p>}
      {data && s && (
        <>
          <div className="kpis">
            <div><small>Messages today</small><strong>{s.todayMessages}</strong></div>
            <div><small>Images today</small><strong>{s.todayImages}</strong></div>
            <div><small>Errors today</small><strong>{s.todayErrors}</strong></div>
            <div><small>Users today</small><strong>{s.todayUsers}</strong></div>
            <div><small>Total messages</small><strong>{s.totalMessages}</strong></div>
            <div><small>Total images</small><strong>{s.totalImages}</strong></div>
            <div><small>Total errors</small><strong>{s.totalErrors}</strong></div>
            <div><small>Unique users</small><strong>{s.totalUsers}</strong></div>
            <div><small>🧠 Learned facts</small><strong>{data.knowledge?.count ?? 0}</strong></div>
            <div><small>✅ Auto-approved / 🧪 Quarantined</small><strong>{data.knowledge?.verified ?? 0} / {data.knowledge?.quarantined ?? 0}</strong></div>
            <div><small>🎯 Avg confidence</small><strong>{data.knowledge?.avgConfidence != null ? `${data.knowledge.avgConfidence}%` : "—"}</strong></div>
            <div><small>👍 / 👎 Feedback</small><strong>{data.knowledge?.feedback?.up ?? 0} / {data.knowledge?.feedback?.down ?? 0}</strong></div>
            <div><small>🗑️ Deletions audited</small><strong>{data.deletions?.counts.total ?? 0}</strong></div>
            <div><small>✅ Deletions verified</small><strong>{data.deletions?.counts.verified ?? 0}</strong></div>
            <div><small>🧪 Benchmark score</small><strong>{data.benchmark?.latest ? `${data.benchmark.latest.score}/100` : "—"}</strong></div>
            <div><small>🛡️ Security events</small><strong>{data.security?.counts.total ?? 0}</strong></div>
          </div>
          {data.learning && (
            <>
              <h2>🎛️ Learning Control Center</h2>
              <p style={{ color: "var(--gray)" }}>
                Hybrid learning: shared auto-approved knowledge for everyone + private per-user memory that is never shared.
                Gate: <b>≥{data.learning.thresholds.autoApprove}% auto-approve</b> · {data.learning.thresholds.quarantine}–{data.learning.thresholds.autoApprove - 1}% quarantine (stored, not used in answers) · &lt;{data.learning.thresholds.quarantine}% reject.
                No model-weight training.
              </p>
              <div className="kpis">
                <div><small>✅ Auto-approved (shared)</small><strong>{data.learning.counts.autoApproved}</strong></div>
                <div><small>🧪 Quarantined</small><strong>{data.learning.counts.quarantined}</strong></div>
                <div><small>🚫 Rejected (audit window)</small><strong>{data.learning.counts.rejected}</strong></div>
                <div><small>⚔️ Conflicted</small><strong>{data.learning.counts.conflicted}</strong></div>
                <div><small>🔒 Private memories</small><strong>{data.learning.counts.privateMemories}</strong></div>
                <div><small>👤 Memory accounts</small><strong>{data.learning.counts.privateMemoryUsers}</strong></div>
                <div><small>🧾 Learning events</small><strong>{data.learning.counts.events}</strong></div>
                <div><small>🧾 Events today</small><strong>{data.learning.counts.eventsToday}</strong></div>
                <div><small>⬆️ Promotions / ⬇️ Demotions</small><strong>{data.learning.counts.promotions} / {data.learning.counts.demotions}</strong></div>
                <div><small>🤝 Corroborations</small><strong>{data.learning.counts.corroborations}</strong></div>
              </div>
              <h3>Modules</h3>
              {data.learning.modules.map((m) => (
                <div className="leadRow" key={m.name}>
                  <div><b>{m.name}</b><br /><small>{m.detail}</small></div>
                  <strong>{m.status === "on" ? "🟢 On" : "⚪ Off"}</strong>
                </div>
              ))}
              <h3>📰 Source registry (credibility)</h3>
              {data.learning.sources.map((src) => (
                <div className="leadRow" key={src.name}>
                  <div>
                    <b>{src.name}</b> · {src.kind.replace(/_/g, " ")}<br />
                    <small>{src.note} · {src.facts} fact(s) · {src.events} event(s) in window</small>
                  </div>
                  <strong>{src.credibility}% {src.tier === "auto_approve" ? "✅" : src.tier === "quarantine" ? "🧪" : "🚫"}</strong>
                </div>
              ))}
              {data.learning.recentEvents.length > 0 && (
                <>
                  <h3>🧾 Recent learning events</h3>
                  {data.learning.recentEvents.map((e) => (
                    <div className="leadRow" key={e.id}>
                      <div>
                        <b>{e.decision === "auto_approved" ? "✅ Auto-approved" : e.decision === "quarantined" ? "🧪 Quarantined" : e.decision === "rejected" ? "🚫 Rejected" : e.decision === "promoted" ? "⬆️ Promoted" : e.decision === "demoted" ? "⬇️ Demoted" : e.decision === "conflicted" ? "⚔️ Conflict" : "🧾 Recorded"}</b>
                        {" · "}{e.event_type.replace(/_/g, " ")}{e.source ? ` · ${e.source}` : ""}{e.confidence != null ? ` · 🎯 ${e.confidence}%` : ""} · {fmtTime(e.created_at)}
                        {e.topic && <p>{e.topic}</p>}
                        {e.reason && <small>{e.reason}</small>}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
          {data.deletions && (
            <>
              <h2>🗑️ Deletion audit log</h2>
              <p style={{ color: "var(--gray)" }}>
                Every user-requested deletion is audited here (counts and steps only — deleted content is never stored).
                Retrieval reads the memory/knowledge tables directly, so memory rows deleted + counts verified zero means the
                vector/search index is cleared; the client cache (chats, library, device images) is wiped on the user&apos;s device
                after the server signal. Success is only reported after verification.
              </p>
              <div className="kpis">
                <div><small>🗑️ Total deletions</small><strong>{data.deletions.counts.total}</strong></div>
                <div><small>✅ Completed</small><strong>{data.deletions.counts.completed}</strong></div>
                <div><small>❌ Failed</small><strong>{data.deletions.counts.failed}</strong></div>
                <div><small>🔍 Verified zero</small><strong>{data.deletions.counts.verified}</strong></div>
                <div><small>📅 Deletions today</small><strong>{data.deletions.counts.today}</strong></div>
                <div><small>🧹 Full data / 🧠 Memory only</small><strong>{data.deletions.counts.allScope} / {data.deletions.counts.memoryScope}</strong></div>
                <div><small>💾 Vector/cache confirmed</small><strong>{data.deletions.counts.cacheConfirmed}</strong></div>
                <div><small>🚫 Training exclusions</small><strong>{data.deletions.counts.trainingExclusions}</strong></div>
              </div>
              {!data.deletions.available && (
                <p style={{ color: "#dc2626" }}>Deletion audit table is not reachable yet — run the latest supabase/schema.sql.</p>
              )}
              {data.deletions.available && data.deletions.recent.length === 0 && (
                <p style={{ color: "var(--gray)" }}>No deletion requests yet. When a user deletes their Menova AI data, the audit record and its vector/cache confirmation will appear here.</p>
              )}
              {data.deletions.recent.map((d) => (
                <div className="leadRow" key={d.id}>
                  <div>
                    <b>{d.status === "completed" ? "✅ Completed" : "❌ Failed"}</b>
                    {" · "}{d.user_email || "Unknown user"}
                    {" · "}{d.scope === "all" ? "🧹 Full data" : d.scope === "memory_item" ? "🧠 Single memory (by ID)" : "🧠 Memory only"}
                    {" · via "}{d.requested_via}
                    {" · "}{fmtTime(d.created_at)}
                    <p>
                      {d.verified ? "🔍 Verified: counts re-queried at zero" : "⚠️ Not verified zero"}
                      {" · "}Vector/search index: {d.vectorIndex === "confirmed" ? "✅ confirmed cleared" : d.vectorIndex === "partial" ? "⚠️ partial" : "❌ not confirmed"}
                      {" · "}Client cache: {d.clientCache === "confirmed" ? "✅ wipe confirmed in workflow" : d.clientCache === "not_applicable" ? "— memory-only scope" : d.clientCache === "pending_confirmation" || d.clientCache === "partial" ? "⏳ signal sent, awaiting client confirmation" : "❌ not confirmed"}
                    </p>
                    <small>
                      Before: {Object.entries(d.counts_before ?? {}).map(([t, n]) => `${t}=${n ?? "?"}`).join(", ") || "—"}
                      {" → "}After: {Object.entries(d.counts_after ?? {}).map(([t, n]) => `${t}=${n ?? "?"}`).join(", ") || "—"}
                      {d.completed_at ? ` · completed ${fmtTime(d.completed_at)}` : ""}
                    </small>
                    {d.steps && d.steps.length > 0 && (
                      <small style={{ display: "block", marginTop: 4 }}>
                        {d.steps.map((st) => `${st.ok ? "✅" : "❌"} ${st.step.replace(/_/g, " ")}`).join(" · ")}
                      </small>
                    )}
                  </div>
                  <strong>{d.verified ? "✅" : "❌"}</strong>
                </div>
              ))}
            </>
          )}
          {data.knowledge && data.knowledge.recent.length > 0 && (
            <>
              <h2>🧠 Self-learning knowledge</h2>
              <p style={{ color: "var(--gray)" }}>
                Public facts Menova AI learned from the internet ({data.knowledge.count} total · {data.knowledge.verified ?? 0} auto-approved · {data.knowledge.quarantined ?? 0} quarantined · {data.knowledge.unverified ?? 0} unverified · {data.knowledge.conflicted ?? 0} conflicted · avg confidence {data.knowledge.avgConfidence ?? "—"}%).
                Only auto-approved facts (≥{data.learning?.thresholds.autoApprove ?? 90}%) are reused in answers; quarantined facts wait for corroboration and user corrections are rejected from shared knowledge. Refreshed when stale. No private user data is stored here.
              </p>
              {data.knowledge.recent.map((k) => (
                <div className="leadRow" key={k.id}>
                  <div>
                    <b>{k.topic}</b> · {k.source} · learned {fmtTime(k.learned_at)}
                    {new Date(k.expires_at).getTime() <= Date.now() ? " · stale (will refresh)" : ""}
                    <p>{k.fact}</p>
                    <small style={{ display: "block" }}>
                      🔎 Source: {k.source_url
                        ? <a href={k.source_url} target="_blank" rel="noreferrer">{k.source_title || k.source_url}</a>
                        : (k.source_title || k.source)}
                      {k.source_published_at ? ` · published ${fmtTime(k.source_published_at)}` : " · published date not exposed"}
                      {k.retrieved_at ? ` · retrieved ${fmtTime(k.retrieved_at)}` : ""}
                    </small>
                    {k.corroborating_sources && k.corroborating_sources.length > 1 && (
                      <small style={{ display: "block" }}>
                        🤝 Corroborated by {k.corroborating_sources.length} independent sources:{" "}
                        {k.corroborating_sources.map((c, ci) => (
                          <span key={ci}>
                            {ci > 0 ? " · " : ""}
                            {c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.source}</a> : c.source}
                            {` (${c.confidence}%${c.publishedAt ? `, ${fmtTime(c.publishedAt)}` : ""})`}
                          </span>
                        ))}
                      </small>
                    )}
                    <small>
                      {k.status === "quarantined" ? "🧪 Quarantined (not used until corroborated to ≥90%)" : k.status === "unverified" ? "⚠️ Unverified (not used in answers)" : k.status === "conflicted" ? "⚔️ Conflicted (not used until refreshed)" : "✅ Auto-approved"}
                      {" · 🎯 "}{k.confidence ?? 75}% confidence
                      {(k.corroboration_count ?? 1) > 1 ? ` · corroborated ×${k.corroboration_count}` : ""}
                      {k.feedback_score ? ` · feedback ${k.feedback_score > 0 ? "+" : ""}${k.feedback_score}` : ""}
                      {" · reused "}{k.hit_count} time{k.hit_count === 1 ? "" : "s"}
                      {k.conflict_note ? <><br />{k.conflict_note}</> : null}
                    </small>
                  </div>
                </div>
              ))}
            </>
          )}
          <h2>🧪 Automated benchmark</h2>
          <p style={{ color: "var(--gray)" }}>
            Real code-path tests with synthetic accounts: memory recall, cross-account isolation, prompt-injection guard,
            multi-source corroboration + source metadata, deletion workflow, and reply latency. Pass/fail with evidence;
            every run is stored.
          </p>
          <button className="btn btnOutline" style={{ width: "auto" }} disabled={benchBusy} onClick={runBenchmark}>
            {benchBusy ? <BrandSpinner /> : "▶ Run benchmark"}
          </button>
          {benchMsg && <p>{benchMsg}</p>}
          {!data.benchmark?.available && (
            <p style={{ color: "#dc2626" }}>Benchmark table is not reachable yet — run the latest supabase/schema.sql.</p>
          )}
          {data.benchmark?.available && !data.benchmark.latest && (
            <p style={{ color: "var(--gray)" }}>No benchmark run yet. Press Run benchmark — results with evidence will appear here.</p>
          )}
          {data.benchmark?.latest && (
            <>
              <div className="kpis">
                <div><small>🏆 Score</small><strong>{data.benchmark.latest.score}/100</strong></div>
                <div><small>✅ Passed</small><strong>{data.benchmark.latest.passed}/{data.benchmark.latest.total}</strong></div>
                <div><small>🕐 Last run</small><strong>{fmtTime(data.benchmark.latest.created_at)}</strong></div>
                <div><small>⏱️ Duration</small><strong>{data.benchmark.latest.duration_ms != null ? `${(data.benchmark.latest.duration_ms / 1000).toFixed(1)}s` : "—"}</strong></div>
                <div><small>🧾 Stored runs</small><strong>{data.benchmark.runs}</strong></div>
              </div>
              {data.benchmark.latest.results.map((t) => (
                <div className="leadRow" key={t.id}>
                  <div>
                    <b>{t.pass ? "✅ PASS" : "❌ FAIL"} · {t.name}</b> · {(t.durationMs / 1000).toFixed(1)}s
                    <p><small>{t.evidence}</small></p>
                  </div>
                  <strong>{t.pass ? "✅" : "❌"}</strong>
                </div>
              ))}
            </>
          )}
          <h2>🛡️ Security event log</h2>
          <p style={{ color: "var(--gray)" }}>
            Auth failures, prompt-injection / poisoning attempts, private-data rejection, rate limits, deletions and
            admin-access denials. Reasons and hashes only — attempted text is never stored.
          </p>
          {!data.security?.available && (
            <p style={{ color: "#dc2626" }}>Security event table is not reachable yet — run the latest supabase/schema.sql.</p>
          )}
          {data.security?.available && (
            <>
              <div className="kpis">
                <div><small>🛡️ Total events</small><strong>{data.security.counts.total}</strong></div>
                <div><small>📅 Today</small><strong>{data.security.counts.today}</strong></div>
                <div><small>🔴 High</small><strong>{data.security.counts.high}</strong></div>
                <div><small>🟠 Medium</small><strong>{data.security.counts.medium}</strong></div>
                <div><small>🟢 Low</small><strong>{data.security.counts.low}</strong></div>
              </div>
              {Object.keys(data.security.counts.byType).length > 0 && (
                <p style={{ color: "var(--gray)" }}>
                  {Object.entries(data.security.counts.byType).sort((a, b) => b[1] - a[1])
                    .map(([t, n]) => `${t.replace(/_/g, " ")}: ${n}`).join(" · ")}
                </p>
              )}
              {data.security.recent.length === 0 && (
                <p style={{ color: "var(--gray)" }}>No security events yet.</p>
              )}
              {data.security.recent.map((e) => (
                <div className="leadRow" key={e.id}>
                  <div>
                    <b>{e.severity === "high" ? "🔴" : e.severity === "medium" ? "🟠" : "🟢"} {e.event_type.replace(/_/g, " ")}</b>
                    {" · "}{e.user_email || "anonymous"}
                    {e.route ? ` · ${e.route}` : ""} · {fmtTime(e.created_at)}
                    {e.reason && <p><small>{e.reason}</small></p>}
                  </div>
                  <strong>{e.severity}</strong>
                </div>
              ))}
            </>
          )}
          {data.knowledge?.feedback && data.knowledge.feedback.recent.length > 0 && (
            <>
              <h2>👍👎 Feedback learning</h2>
              <p style={{ color: "var(--gray)" }}>
                {data.knowledge.feedback.up} positive · {data.knowledge.feedback.down} negative · {data.knowledge.feedback.corrections} corrections (rejected from shared knowledge; kept as feedback until a registry source states the fact).
              </p>
              {data.knowledge.feedback.recent.map((f) => (
                <div className="leadRow" key={f.id}>
                  <div>
                    <b>{f.rating === 1 ? "👍" : "👎"} {f.user_email || "Unknown user"}</b> · {fmtTime(f.created_at)}
                    {f.prompt && <p>“{f.prompt}”</p>}
                    {f.correction && <small>Correction (feedback only): {f.correction}</small>}
                  </div>
                </div>
              ))}
            </>
          )}
          {s.avgLatencyMs !== null && (
            <p style={{ color: "var(--gray)" }}>Average reply time: <b>{(s.avgLatencyMs / 1000).toFixed(1)}s</b></p>
          )}

          <h2>Last 7 days</h2>
          <div style={{ display: "grid", gap: 6 }}>
            {data.days.map((d) => (
              <div key={d.day} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
                <span style={{ width: 86, color: "var(--gray)" }}>{d.day.slice(5)}</span>
                <div style={{ flex: 1, height: 14, background: "var(--soft)", border: "1px solid var(--line)", borderRadius: 7, overflow: "hidden", display: "flex" }}>
                  <div style={{ width: `${(d.messages / maxDay) * 100}%`, background: "#1c73a4" }} />
                  <div style={{ width: `${(d.images / maxDay) * 100}%`, background: "#ea481d" }} />
                  <div style={{ width: `${(d.errors / maxDay) * 100}%`, background: "#dc2626" }} />
                </div>
                <span style={{ minWidth: 130 }}>💬 {d.messages} · 🎨 {d.images} · ⚠️ {d.errors}</span>
              </div>
            ))}
          </div>

          <h2>Top users</h2>
          {data.topUsers.length === 0 && <p style={{ color: "var(--gray)" }}>No AI activity yet.</p>}
          {data.topUsers.map((u) => (
            <div className="leadRow" key={u.email}>
              <div>
                <b>{u.email}</b><br />
                <small>💬 {u.messages} messages · 🎨 {u.images} images · ⚠️ {u.errors} errors · last {fmtTime(u.lastAt)}</small>
              </div>
              <strong>{u.total}</strong>
            </div>
          ))}

          {data.recentErrors.length > 0 && (
            <>
              <h2>Recent errors</h2>
              {data.recentErrors.map((e) => (
                <div className="leadRow" key={e.id}>
                  <div>
                    <b>{e.user_email || "Unknown user"}</b> · {fmtTime(e.created_at)}<br />
                    {e.prompt && <small>“{e.prompt}”</small>}
                    {e.error && <p style={{ color: "#dc2626" }}>{e.error}</p>}
                  </div>
                </div>
              ))}
            </>
          )}

          <h2>Recent activity</h2>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <input
              style={{ flex: 1, minWidth: 200 }}
              placeholder="Search prompt, email or error…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") load(q, kind); }}
            />
            <select value={kind} onChange={(e) => { setKind(e.target.value); load(q, e.target.value); }} style={{ width: "auto" }}>
              <option value="all">All</option>
              <option value="chat">💬 Chat</option>
              <option value="image">🎨 Image</option>
              <option value="error">⚠️ Error</option>
            </select>
            <button className="btn btnOutline" style={{ width: "auto" }} disabled={busy} onClick={() => load(q, kind)}>
              {busy ? <BrandSpinner /> : "Search"}
            </button>
            <button className="btn btnOutline" style={{ width: "auto" }} disabled={busy} onClick={() => { setQ(""); setKind("all"); load("", "all"); }}>
              ↻ Refresh
            </button>
          </div>
          {data.events.length === 0 && <p style={{ color: "var(--gray)" }}>No events match.</p>}
          {data.events.map((e) => (
            <div className="leadRow" key={e.id}>
              <div>
                <b>{kindLabel(e.kind)}</b> · {e.user_email || "Unknown user"} · {fmtTime(e.created_at)}
                {e.latency_ms !== null && <> · {(e.latency_ms / 1000).toFixed(1)}s</>}
                {e.prompt && <p>“{e.prompt}”</p>}
                {e.error && <p style={{ color: "#dc2626" }}>{e.error}</p>}
              </div>
              <span>{e.success ? "✅" : "❌"}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
