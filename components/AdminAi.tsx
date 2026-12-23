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
  knowledge?: {
    count: number; fresh: number;
    recent: { id: string; topic: string; fact: string; source: string; learned_at: string; expires_at: string; hit_count: number }[];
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
          </div>
          {data.knowledge && data.knowledge.recent.length > 0 && (
            <>
              <h2>🧠 Self-learning knowledge</h2>
              <p style={{ color: "var(--gray)" }}>
                Verified public facts Menova AI learned from the internet ({data.knowledge.count} total, {data.knowledge.fresh} fresh in latest list).
                Reused in future answers and refreshed when stale. No private user data is stored here.
              </p>
              {data.knowledge.recent.map((k) => (
                <div className="leadRow" key={k.id}>
                  <div>
                    <b>{k.topic}</b> · {k.source} · learned {fmtTime(k.learned_at)}
                    {new Date(k.expires_at).getTime() <= Date.now() ? " · stale (will refresh)" : ""}
                    <p>{k.fact}</p>
                    <small>Reused {k.hit_count} time{k.hit_count === 1 ? "" : "s"}</small>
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
