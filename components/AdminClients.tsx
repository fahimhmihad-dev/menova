"use client";
import { useCallback, useEffect, useState } from "react";
import { BrandSpinner } from "./BrandLoader";
import { STAGES, taka, fmtDate, type Project, type Payment, type Ticket, type TicketMessage, type PortalFile, type Feedback } from "@/lib/portal";

type Profile = { id: string; name: string | null; email: string | null; created_at: string };
type Data = { profiles: Profile[]; projects: Project[]; payments: Payment[]; tickets: Ticket[]; messages: TicketMessage[]; files: PortalFile[]; feedback: Feedback[] };

async function api(body: Record<string, unknown>) {
  const res = await fetch("/api/admin/clients", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

export default function AdminClients() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<string>("");
  const [form, setForm] = useState<Record<string, string>>({});
  const [payAmount, setPayAmount] = useState(""); const [payMethod, setPayMethod] = useState("bKash"); const [payNote, setPayNote] = useState("");
  const [replies, setReplies] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/clients");
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || "Could not load clients"); return; }
    setData(d); setErr("");
    if (!sel && d.profiles?.[0]) setSel(d.profiles[0].id);
  }, [sel]);

  useEffect(() => { load(); }, [load]);

  const client = data?.profiles.find((p) => p.id === sel);
  const project = data?.projects.find((p) => p.owner_id === sel) || null;
  const payments = (data?.payments || []).filter((p) => p.owner_id === sel);
  const tickets = (data?.tickets || []).filter((t) => t.owner_id === sel);
  const feedback = (data?.feedback || []).filter((f) => f.owner_id === sel);
  const paid = payments.reduce((s, p) => s + Number(p.amount || 0), 0);

  useEffect(() => {
    if (!client) return;
    setForm({
      title: project?.title || `${client.name || "Client"} Website Project`,
      package_name: project?.package_name || "", stage: project?.stage || "Consultation",
      next_step: project?.next_step || "", preview_url: project?.preview_url || "",
      live_url: project?.live_url || "", client_admin_url: project?.client_admin_url || "",
      domain: project?.domain || "", domain_expiry: project?.domain_expiry || "",
      hosting_expiry: project?.hosting_expiry || "", quote_total: String(project?.quote_total || 0),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, data?.projects.length]);

  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true); setMsg(""); setErr("");
    try { await fn(); setMsg(ok); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(false); }
  }

  async function saveProject() {
    if (!client) return;
    const stageDates = { ...(project?.stage_dates || {}) };
    if (!stageDates[form.stage]) stageDates[form.stage] = new Date().toISOString().slice(0, 10);
    await run(async () => {
      await api({ action: "save_project", project: {
        id: project?.id, owner_id: client.id, title: form.title, package_name: form.package_name || null,
        stage: form.stage, stage_dates: stageDates, next_step: form.next_step || null,
        preview_url: form.preview_url || null, live_url: form.live_url || null,
        client_admin_url: form.client_admin_url || null, domain: form.domain || null,
        domain_expiry: form.domain_expiry || null, hosting_expiry: form.hosting_expiry || null,
        quote_total: Number(form.quote_total) || 0,
      } });
    }, "Project saved ✓ Client notified.");
  }

  async function deliverable(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f || !client) return;
    if (f.size > 8 * 1024 * 1024) { setErr("File too large (max 8MB)."); return; }
    const base64 = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1] || "");
      r.onerror = reject; r.readAsDataURL(f);
    });
    await run(async () => { await api({ action: "deliverable", owner_id: client.id, project_id: project?.id || null, name: f.name, mime: f.type, base64 }); },
      "Deliverable uploaded ✓ Client notified.");
  }

  if (err && !data) return <div className="adminCard"><h2>Clients</h2><p className="err">{err}</p><button className="btn btnOutline" onClick={load}>Retry</button></div>;
  if (!data) return <div className="adminCard"><h2>Clients</h2><p><BrandSpinner /> Loading clients…</p></div>;

  const F = (k: string, label: string, type = "text", ph = "") => (
    <label>{label}<input type={type} placeholder={ph} value={form[k] || ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>
  );

  return (
    <div className="adminCard">
      <h2>Clients ({data.profiles.length})</h2>
      {msg && <p className="formMsg saveMsg"><span className="successCheck">✓</span>{msg}</p>}
      {err && <p className="err">{err}</p>}
      {data.profiles.length === 0 && <p style={{ color: "var(--gray)" }}>No client accounts yet. When a client signs up, they will appear here — then create their project below.</p>}
      {data.profiles.length > 0 && <>
        <label>Select client
          <select value={sel} onChange={(e) => setSel(e.target.value)} style={{ padding: "12px 14px", border: "1px solid var(--line)", borderRadius: 12, font: "inherit" }}>
            {data.profiles.map((p) => {
              const pr = data.projects.find((x) => x.owner_id === p.id);
              return <option key={p.id} value={p.id}>{p.name || "Client"} · {p.email}{pr ? ` · ${pr.stage}` : " · no project yet"}</option>;
            })}
          </select></label>

        <h2>{project ? "Project" : "Create project"} — {client?.name || client?.email}</h2>
        <div className="row2">{F("title", "Project title")}{F("package_name", "Package name", "text", "e.g. Growth")}</div>
        <div className="row2">
          <label>Stage<select value={form.stage || "Consultation"} onChange={(e) => setForm({ ...form, stage: e.target.value })}
            style={{ padding: "12px 14px", border: "1px solid var(--line)", borderRadius: 12, font: "inherit" }}>
            {STAGES.map((s) => <option key={s}>{s}</option>)}</select></label>
          {F("quote_total", "Quote total (৳)", "number")}
        </div>
        {F("next_step", "Next step (client sees this)", "text", "e.g. Design preview ready — please review")}
        <div className="row2">{F("preview_url", "Preview URL", "url")}{F("live_url", "Live URL", "url")}</div>
        <div className="row2">{F("client_admin_url", "Client admin URL", "url")}{F("domain", "Domain", "text", "example.com")}</div>
        <div className="row2">{F("domain_expiry", "Domain expiry", "date")}{F("hosting_expiry", "Hosting expiry", "date")}</div>
        <button className="btn btnAccent" disabled={busy} onClick={saveProject}>{busy ? <><BrandSpinner /> Saving…</> : project ? "Save project + notify client" : "Create project + notify client"}</button>

        {feedback.length > 0 && <div>
          <h2>Client feedback</h2>
          {feedback.slice(0, 5).map((f) => <p key={f.id} style={{ color: "var(--gray)" }}>
            {f.action === "approved" ? "✓ Approved" : "✎ Change requested"} · {fmtDate(f.created_at)}{f.note ? ` — ${f.note}` : ""}</p>)}
        </div>}

        {project && <>
          <h2>Payments — paid {taka(paid)} / quote {taka(Number(project.quote_total || 0))} / due {taka(Math.max(0, Number(project.quote_total || 0) - paid))}</h2>
          {payments.map((p) => <div className="leadRow" key={p.id}>
            <div><b>{taka(Number(p.amount))}</b> · {p.method || ""}<br /><small>{fmtDate(p.paid_at)}{p.note ? ` · ${p.note}` : ""}</small></div>
            <button className="btn btnOutline" style={{ width: "auto" }} onClick={() => run(async () => { await api({ action: "delete_payment", id: p.id }); }, "Payment removed")}>Delete</button>
          </div>)}
          <div className="row2">
            <label>Amount (৳)<input type="number" min="1" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></label>
            <label>Method<select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} style={{ padding: "12px 14px", border: "1px solid var(--line)", borderRadius: 12, font: "inherit" }}>
              {["bKash", "Nagad", "Bank", "Cash", "EPS"].map((m) => <option key={m}>{m}</option>)}</select></label>
          </div>
          <label>Note<input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="e.g. Advance" /></label>
          <button className="btn btnAccent" disabled={busy || !Number(payAmount)}
            onClick={() => run(async () => { await api({ action: "record_payment", project_id: project.id, owner_id: sel, amount: Number(payAmount), method: payMethod, note: payNote }); setPayAmount(""); setPayNote(""); }, "Payment recorded ✓ Client notified.")}>
            Record payment</button>

          <h2>Deliverable file</h2>
          <label className="btn btnOutline" style={{ cursor: "pointer", display: "inline-flex", width: "fit-content" }}>
            Upload deliverable (max 8MB)<input type="file" hidden onChange={deliverable} /></label>
        </>}

        <h2>Support tickets ({tickets.length})</h2>
        {tickets.length === 0 && <p style={{ color: "var(--gray)" }}>No tickets from this client.</p>}
        {tickets.map((t) => <div key={t.id} style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 16, display: "grid", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <b>{t.subject}</b><span className={`statusBadge st-${t.status}`}>{t.status}</span></div>
          <div className="thread">
            {data.messages.filter((m) => m.ticket_id === t.id).map((m) => (
              <div key={m.id} className={`threadMsg ${m.sender}`}><small>{m.sender === "admin" ? "Menova Support" : "Client"} · {fmtDate(m.created_at)}</small><p>{m.body}</p></div>))}
          </div>
          <label>Reply<textarea rows={2} value={replies[t.id] || ""} onChange={(e) => setReplies({ ...replies, [t.id]: e.target.value })} /></label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn btnAccent" style={{ width: "auto" }} disabled={busy || !(replies[t.id] || "").trim()}
              onClick={() => run(async () => { await api({ action: "reply_ticket", ticket_id: t.id, owner_id: sel, body: replies[t.id] }); setReplies({ ...replies, [t.id]: "" }); }, "Reply sent ✓")}>Send reply</button>
            {t.status !== "resolved"
              ? <button className="btn btnOutline" style={{ width: "auto" }} onClick={() => run(async () => { await api({ action: "set_ticket_status", ticket_id: t.id, status: "resolved" }); }, "Ticket resolved ✓")}>Mark resolved</button>
              : <button className="btn btnOutline" style={{ width: "auto" }} onClick={() => run(async () => { await api({ action: "set_ticket_status", ticket_id: t.id, status: "open" }); }, "Ticket reopened")}>Reopen</button>}
          </div>
        </div>)}
      </>}
    </div>
  );
}
