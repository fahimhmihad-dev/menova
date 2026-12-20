"use client";
import { useCallback, useEffect, useState } from "react";
import { BrandSpinner } from "./BrandLoader";
import ThemeToggle from "./ThemeToggle";
import { getBrowserSupabase } from "@/lib/supabase-browser";
import { optimizeImageToWebP } from "@/lib/image";
import { ensureProfileStore } from "./AuthForm";
import { STAGES, taka, fmtDate, daysLeft, stageIndex, type Project, type Payment, type Ticket, type TicketMessage, type PortalFile, type PortalNotification } from "@/lib/portal";

const TABS = ["Overview", "My Project", "Quote & Payment", "Support", "Files", "Website Info", "Settings"] as const;
type Tab = (typeof TABS)[number];

export default function Dashboard() {
  const [tab, setTab] = useState<Tab>("Overview");
  const [loading, setLoading] = useState(true);
  const [setupError, setSetupError] = useState("");
  const [userId, setUserId] = useState(""); const [email, setEmail] = useState(""); const [name, setName] = useState("");
  const [project, setProject] = useState<Project | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [files, setFiles] = useState<PortalFile[]>([]);
  const [notes, setNotes] = useState<PortalNotification[]>([]);
  const [msg, setMsg] = useState(""); const [saving, setSaving] = useState(false);
  const [openTicket, setOpenTicket] = useState<string>("");
  const [tSubject, setTSubject] = useState(""); const [tBody, setTBody] = useState(""); const [tShot, setTShot] = useState<File | null>(null);
  const [reply, setReply] = useState("");
  const [feedbackNote, setFeedbackNote] = useState("");
  const [sName, setSName] = useState(""); const [sPhone, setSPhone] = useState(""); const [sAddress, setSAddress] = useState("");
  const [storeId, setStoreId] = useState("");

  const load = useCallback(async () => {
    const sb = getBrowserSupabase();
    if (!sb) { setSetupError("Portal is not set up yet. Please contact Menova support."); setLoading(false); return; }
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { window.location.href = "/login"; return; }
    const user = session.user;
    setUserId(user.id); setEmail(user.email || "");
    const meta = user.user_metadata || {};
    setName(meta.name || "");
    await ensureProfileStore(sb, user.id, meta.name || "", meta.store_name || "", user.email || "");
    const { data: stores } = await sb.from("stores").select("*").eq("owner_id", user.id).limit(1);
    if (stores?.[0]) { setStoreId(stores[0].id); setSName(stores[0].name || ""); setSPhone(stores[0].phone || ""); setSAddress(stores[0].address || ""); }
    const proj = await sb.from("projects").select("*").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(1);
    if (proj.error) { setSetupError("Your client portal is being prepared. Please try again in a little while, or contact Menova support."); setLoading(false); return; }
    setProject((proj.data?.[0] as Project) || null);
    const [pay, tick, msgR, fil, not] = await Promise.all([
      sb.from("payments").select("*").eq("owner_id", user.id).order("paid_at", { ascending: false }),
      sb.from("tickets").select("*").eq("owner_id", user.id).order("updated_at", { ascending: false }),
      sb.from("ticket_messages").select("*").eq("owner_id", user.id).order("created_at", { ascending: true }),
      sb.from("files").select("*").eq("owner_id", user.id).order("created_at", { ascending: false }),
      sb.from("notifications").select("*").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(30),
    ]);
    setPayments((pay.data as Payment[]) || []); setTickets((tick.data as Ticket[]) || []);
    setMessages((msgR.data as TicketMessage[]) || []); setFiles((fil.data as PortalFile[]) || []);
    setNotes((not.data as PortalNotification[]) || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const sb = getBrowserSupabase();
    const { data: sub } = sb?.auth.onAuthStateChange((e) => { if (e === "SIGNED_OUT") window.location.href = "/login"; }) || { data: null };
    return () => sub?.subscription.unsubscribe();
  }, [load]);

  async function logout() { await getBrowserSupabase()?.auth.signOut(); window.location.href = "/"; }

  const paid = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
  const total = Number(project?.quote_total || 0);
  const due = Math.max(0, total - paid);
  const openTickets = tickets.filter((t) => t.status !== "resolved").length;
  const unread = notes.filter((n) => !n.is_read).length;
  const idx = stageIndex(project?.stage);

  async function uploadToFiles(file: File): Promise<{ path: string; name: string; size: number; mime: string }> {
    const sb = getBrowserSupabase()!;
    let upload: File = file;
    if (file.type.startsWith("image/")) upload = (await optimizeImageToWebP(file, { maxDimension: 1600 })).file;
    if (upload.size > 10 * 1024 * 1024) throw new Error("File too large (max 10MB).");
    const safe = upload.name.replace(/[^\w.\- ]+/g, "_");
    const path = `${userId}/${Date.now()}-${safe}`;
    const { error } = await sb.storage.from("menova-files").upload(path, upload, { contentType: upload.type || "application/octet-stream" });
    if (error) throw new Error("Upload failed: " + error.message);
    return { path, name: upload.name, size: upload.size, mime: upload.type };
  }

  async function createTicket(e: React.FormEvent) {
    e.preventDefault(); const sb = getBrowserSupabase(); if (!sb) return;
    setSaving(true); setMsg("");
    try {
      let attachment: string | null = null;
      if (tShot) { const up = await uploadToFiles(tShot); attachment = up.path; }
      const { data: t, error } = await sb.from("tickets").insert({ owner_id: userId, project_id: project?.id || null, subject: tSubject.trim(), status: "open" }).select().single();
      if (error) throw error;
      const { error: mErr } = await sb.from("ticket_messages").insert({ ticket_id: t.id, owner_id: userId, sender: "client", body: tBody.trim(), attachment_url: attachment });
      if (mErr) throw mErr;
      setTSubject(""); setTBody(""); setTShot(null); setMsg("Ticket created ✓ Menova team will reply here.");
      await load(); setOpenTicket(t.id);
    } catch (err) { setMsg(err instanceof Error ? err.message : "Could not create ticket."); }
    finally { setSaving(false); }
  }

  async function sendReply(ticketId: string) {
    const sb = getBrowserSupabase(); if (!sb || !reply.trim()) return;
    setSaving(true);
    const { error } = await sb.from("ticket_messages").insert({ ticket_id: ticketId, owner_id: userId, sender: "client", body: reply.trim() });
    if (!error) { await sb.from("tickets").update({ status: "open", updated_at: new Date().toISOString() }).eq("id", ticketId); setReply(""); await load(); }
    else setMsg(error.message);
    setSaving(false);
  }

  async function sendFeedback(action: "approved" | "change_requested") {
    const sb = getBrowserSupabase(); if (!sb || !project) return;
    setSaving(true);
    const { error } = await sb.from("project_feedback").insert({ project_id: project.id, owner_id: userId, action, note: feedbackNote.trim() || null });
    setSaving(false);
    if (error) setMsg(error.message);
    else { setFeedbackNote(""); setMsg(action === "approved" ? "Approved ✓ Thank you! Menova team has been notified." : "Change request sent ✓ Menova team will review it."); }
  }

  async function onFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return; const sb = getBrowserSupabase(); if (!sb) return;
    setSaving(true); setMsg("");
    try {
      const up = await uploadToFiles(f);
      const { error } = await sb.from("files").insert({ owner_id: userId, project_id: project?.id || null, name: up.name, path: up.path, size: up.size, mime: up.mime, source: "client" });
      if (error) throw error;
      setMsg("File uploaded ✓"); await load();
    } catch (err) { setMsg(err instanceof Error ? err.message : "Upload failed."); }
    finally { setSaving(false); }
  }

  async function downloadFile(f: PortalFile) {
    const sb = getBrowserSupabase(); if (!sb) return;
    const { data, error } = await sb.storage.from("menova-files").createSignedUrl(f.path, 3600);
    if (error || !data) { setMsg("Could not create download link."); return; }
    window.open(data.signedUrl, "_blank");
  }

  async function deleteFile(f: PortalFile) {
    if (!window.confirm(`Delete "${f.name}"?`)) return;
    const sb = getBrowserSupabase(); if (!sb) return;
    await sb.storage.from("menova-files").remove([f.path]);
    await sb.from("files").delete().eq("id", f.id);
    await load();
  }

  async function markAllRead() {
    const sb = getBrowserSupabase(); if (!sb) return;
    await sb.from("notifications").update({ is_read: true }).eq("owner_id", userId).eq("is_read", false);
    setNotes(notes.map((n) => ({ ...n, is_read: true })));
  }

  async function payNow() {
    setSaving(true); setMsg("");
    try {
      const res = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountBdt: due, orderId: project ? `menova-${project.id}` : undefined, name, email, description: "Menova project payment" }) });
      const data = await res.json().catch(() => ({}));
      setMsg(data.message || data.error || "Online payment (EPS) is coming soon — please contact Menova to pay.");
      if (data.url) window.location.href = data.url;
    } catch { setMsg("Online payment (EPS) is coming soon — please contact Menova to pay."); }
    finally { setSaving(false); }
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault(); const sb = getBrowserSupabase(); if (!sb || !storeId) return;
    setSaving(true);
    const { error } = await sb.from("stores").update({ name: sName.trim(), phone: sPhone.trim() || null, address: sAddress.trim() || null }).eq("id", storeId);
    setSaving(false); setMsg(error ? "Could not save: " + error.message : "Saved ✓");
  }

  if (loading) return <main className="dashLoading"><BrandSpinner size={42} /><p>Loading your client portal…</p></main>;
  if (setupError) return (
    <main className="dashLoading">
      {/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoImg logoLightOnly" src="/brand/logo.webp" alt="Menova" /><img className="logoImg logoDarkOnly" src="/brand/logo-dark.webp" alt="" aria-hidden="true" />
      <p>{setupError}</p><button className="btn btnAccent" onClick={logout}>Logout</button>
    </main>
  );

  const noProject = (
    <article className="card dashCard emptyState">
      <h3>Your project is being set up</h3>
      <p>Menova team is preparing your project. Once it starts, progress, quote, files and updates will appear here. Need anything now? Open a support ticket.</p>
      <button className="btn btnAccent" style={{ marginTop: 16 }} onClick={() => setTab("Support")}>Contact support</button>
    </article>
  );

  return (
    <main className="dashShell">
      <aside className="dashSide">
        <a href="/" aria-label="Menova home">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoImgDark" src="/brand/logo-dark.webp" alt="Menova — Born To Build" /></a>
        <nav>{TABS.map((t) => (
          <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
            {t}{t === "Support" && openTickets > 0 ? ` (${openTickets})` : ""}
          </button>))}</nav>
        <div className="dashSideFoot"><div className="sideThemeRow"><ThemeToggle /></div>
          <span className="planBadge">{project?.package_name ? `${project.package_name} package` : "Custom project"}</span>
          <small>{email}</small>
          <button className="btn btnOutline" onClick={logout}>Logout</button>
        </div>
      </aside>
      <section className="dashBody">
        <header className="dashTop">
          <div><h1>{project?.title || sName || "My Project"}</h1><p>{tab}{name ? ` · ${name}` : ""}</p></div>
          <span className="planBadge">{project ? project.stage : "Getting started"}</span>
        </header>
        {msg && <p className="authNotice" role="status">{msg}</p>}

        {tab === "Overview" && <>
          {!project ? noProject : <>
            <article className="card dashCard">
              <h3>Project progress — {project.stage}</h3>
              <div className="progressBar"><span style={{ width: `${((idx + 1) / STAGES.length) * 100}%` }} /></div>
              <div className="stageRow">{STAGES.map((s, i) => <span key={s} className={i <= idx ? "done" : ""}>{s}</span>)}</div>
              {project.next_step && <p style={{ marginTop: 12 }}><b>Next step:</b> {project.next_step}</p>}
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
                {project.preview_url && <a className="btn btnOutline" href={project.preview_url} target="_blank" rel="noreferrer">View preview</a>}
                {project.live_url && <a className="btn btnAccent" href={project.live_url} target="_blank" rel="noreferrer">Visit live website</a>}
                <button className="btn btnOutline" onClick={() => setTab("My Project")}>Project details</button>
              </div>
            </article>
            <div className="kpis">
              <div><small>Quote total</small><strong>{total ? taka(total) : "To be confirmed"}</strong></div>
              <div><small>Paid</small><strong>{taka(paid)}</strong></div>
              <div><small>Due</small><strong>{taka(due)}</strong></div>
              <div><small>Open tickets</small><strong>{openTickets}</strong></div>
            </div>
          </>}
          <article className="card dashCard">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <h3>Notifications {unread > 0 && <span className="planBadge">{unread} new</span>}</h3>
              {unread > 0 && <button className="textLink" style={{ margin: 0 }} onClick={markAllRead}>Mark all read</button>}
            </div>
            {notes.length === 0 ? <p style={{ color: "var(--gray)", marginTop: 8 }}>No notifications yet. Project updates will appear here.</p>
              : <ul className="noteList">{notes.slice(0, 10).map((n) => (
                  <li key={n.id} className={n.is_read ? "" : "unread"}><b>{n.title}</b>{n.body && <span> — {n.body}</span>}<small>{fmtDate(n.created_at)}</small></li>))}</ul>}
          </article>
        </>}

        {tab === "My Project" && (!project ? noProject : <>
          <article className="card dashCard">
            <h3>{project.title}{project.package_name ? ` · ${project.package_name} package` : ""}</h3>
            <ol className="timeline">
              {STAGES.map((s, i) => (
                <li key={s} className={i < idx ? "done" : i === idx ? "current" : ""}>
                  <span className="tlDot">{i < idx ? "✓" : i + 1}</span>
                  <div><b>{s}</b><small>{project.stage_dates?.[s] ? fmtDate(project.stage_dates[s]) : i === idx ? "In progress" : i < idx ? "Done" : "Upcoming"}</small></div>
                </li>))}
            </ol>
            {project.next_step && <p style={{ marginTop: 12 }}><b>Next step:</b> {project.next_step}</p>}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
              {project.preview_url && <a className="btn btnAccent" href={project.preview_url} target="_blank" rel="noreferrer">View preview</a>}
              {project.live_url && <a className="btn btnOutline" href={project.live_url} target="_blank" rel="noreferrer">Live website</a>}
            </div>
          </article>
          <article className="card dashCard">
            <h3>Your feedback</h3>
            <p style={{ color: "var(--gray)" }}>Checked the preview? Approve it, or tell us what to change.</p>
            <form className="authForm dashForm" onSubmit={(e) => e.preventDefault()} style={{ marginTop: 12 }}>
              <label>Note (optional)<textarea rows={3} value={feedbackNote} onChange={(e) => setFeedbackNote(e.target.value)} placeholder="e.g. Logo ta boro korun, color thik ache…" /></label>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button className="btn btnAccent" disabled={saving} onClick={() => sendFeedback("approved")}>✓ Approve</button>
                <button className="btn btnOutline" disabled={saving} onClick={() => sendFeedback("change_requested")}>Request change</button>
              </div>
            </form>
          </article>
        </>)}

        {tab === "Quote & Payment" && (!project ? noProject : <>
          <div className="kpis">
            <div><small>Quote total</small><strong>{total ? taka(total) : "To be confirmed"}</strong></div>
            <div><small>Paid</small><strong>{taka(paid)}</strong></div>
            <div><small>Due</small><strong>{taka(due)}</strong></div>
            <div><small>Status</small><strong>{total && due === 0 ? "Fully paid ✓" : paid > 0 ? "Partially paid" : "Not paid yet"}</strong></div>
          </div>
          <article className="card dashCard invoiceCard">
            <h3>Invoice — {project.title}</h3>
            <p style={{ color: "var(--gray)" }}>Menova · Born To Build{project.package_name ? ` · ${project.package_name} package` : ""} · {fmtDate(new Date().toISOString())}</p>
            <table className="payTable"><tbody>
              <tr><td>Project quote</td><td>{total ? taka(total) : "To be confirmed after discussion"}</td></tr>
              <tr><td>Paid so far</td><td>{taka(paid)}</td></tr>
              <tr className="payTotal"><td>Due</td><td>{taka(due)}</td></tr>
            </tbody></table>
            <div className="noPrint" style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
              {due > 0 && <button className="btn btnAccent" disabled={saving} onClick={payNow}>{saving ? <><BrandSpinner /> Please wait…</> : `Pay ${taka(due)} online`}</button>}
              <button className="btn btnOutline" onClick={() => window.print()}>Print / Save PDF</button>
            </div>
            <p className="sub left noPrint" style={{ margin: "12px 0 0" }}>Online payment (EPS) is coming soon. Until then, Menova team will guide you to pay and record it here.</p>
          </article>
          <article className="card dashCard">
            <h3>Payment history</h3>
            {payments.length === 0 ? <p style={{ color: "var(--gray)", marginTop: 8 }}>No payments recorded yet.</p>
              : <table className="payTable"><tbody>{payments.map((p) => (
                  <tr key={p.id}><td>{fmtDate(p.paid_at)}{p.method ? ` · ${p.method}` : ""}{p.note ? ` · ${p.note}` : ""}</td><td>{taka(Number(p.amount))}</td></tr>))}</tbody></table>}
          </article>
        </>)}

        {tab === "Support" && <>
          <article className="card dashCard">
            <h3>New support ticket</h3>
            <form onSubmit={createTicket} className="authForm dashForm">
              <label>Subject<input required value={tSubject} onChange={(e) => setTSubject(e.target.value)} placeholder="e.g. Homepage e phone number change korte chai" /></label>
              <label>Message<textarea required rows={4} value={tBody} onChange={(e) => setTBody(e.target.value)} placeholder="Problem ba request ta details e likhun…" /></label>
              <label>Screenshot (optional, auto WebP)<input type="file" accept="image/*" onChange={(e) => setTShot(e.target.files?.[0] || null)} /></label>
              <button className="btn btnAccent" disabled={saving}>{saving ? <><BrandSpinner /> Sending…</> : "Send ticket"}</button>
            </form>
          </article>
          {tickets.length === 0
            ? <article className="card dashCard emptyState"><h3>No tickets yet</h3><p>Any problem or change request — open a ticket above.</p></article>
            : tickets.map((t) => (
              <article className="card dashCard" key={t.id}>
                <button className="ticketHead" onClick={() => setOpenTicket(openTicket === t.id ? "" : t.id)}>
                  <span><b>{t.subject}</b><small> · {fmtDate(t.created_at)}</small></span>
                  <span className={`statusBadge st-${t.status}`}>{t.status === "open" ? "Open" : t.status === "replied" ? "Replied" : "Resolved ✓"}</span>
                </button>
                {openTicket === t.id && <>
                  <div className="thread">
                    {messages.filter((m) => m.ticket_id === t.id).map((m) => (
                      <div key={m.id} className={`threadMsg ${m.sender}`}>
                        <small>{m.sender === "admin" ? "Menova Support" : "You"} · {fmtDate(m.created_at)}</small>
                        <p>{m.body}</p>
                        {m.attachment_url && <small>📎 Attachment saved with ticket</small>}
                      </div>))}
                  </div>
                  {t.status !== "resolved" && <form className="authForm dashForm" onSubmit={(e) => { e.preventDefault(); sendReply(t.id); }}>
                    <label>Reply<textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write a reply…" /></label>
                    <button className="btn btnAccent" disabled={saving || !reply.trim()}>Send reply</button>
                  </form>}
                </>}
              </article>))}
        </>}

        {tab === "Files" && <>
          <article className="card dashCard">
            <h3>Upload file</h3>
            <p style={{ color: "var(--gray)" }}>Logo, photos, content — images auto-convert to WebP for fast loading. Documents up to 10MB.</p>
            <label className="btn btnAccent" style={{ marginTop: 14, cursor: "pointer", display: "inline-flex" }}>
              {saving ? <><BrandSpinner /> Uploading…</> : "Choose file"}
              <input type="file" hidden onChange={onFilePick} accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.zip,.txt" />
            </label>
          </article>
          {files.length === 0
            ? <article className="card dashCard emptyState"><h3>No files yet</h3><p>Files you upload and deliverables from Menova will appear here.</p></article>
            : <article className="card dashCard"><h3>Your files</h3>
                <ul className="fileList">{files.map((f) => (
                  <li key={f.id}>
                    <div><b>{f.name}</b><small>{f.source === "menova" ? "From Menova" : "Uploaded by you"} · {fmtDate(f.created_at)}{f.size ? ` · ${Math.round(f.size / 1024)} KB` : ""}</small></div>
                    <span style={{ display: "flex", gap: 12 }}>
                      <button className="textLink" style={{ margin: 0 }} onClick={() => downloadFile(f)}>Download</button>
                      {f.source === "client" && <button className="textLink" style={{ margin: 0, color: "#b3261e" }} onClick={() => deleteFile(f)}>Delete</button>}
                    </span>
                  </li>))}</ul></article>}
        </>}

        {tab === "Website Info" && (!project ? noProject : (
          <article className="card dashCard">
            <h3>Website information</h3>
            <table className="payTable"><tbody>
              <tr><td>Live website</td><td>{project.live_url ? <a href={project.live_url} target="_blank" rel="noreferrer">{project.live_url}</a> : "Not live yet"}</td></tr>
              <tr><td>Preview</td><td>{project.preview_url ? <a href={project.preview_url} target="_blank" rel="noreferrer">{project.preview_url}</a> : "—"}</td></tr>
              <tr><td>Your website admin</td><td>{project.client_admin_url ? <a href={project.client_admin_url} target="_blank" rel="noreferrer">{project.client_admin_url}</a> : "Will be shared when ready"}</td></tr>
              <tr><td>Domain</td><td>{project.domain || "—"}</td></tr>
              <tr><td>Domain expiry</td><td>{fmtDate(project.domain_expiry)}{daysLeft(project.domain_expiry) !== null && <> · <b style={{ color: (daysLeft(project.domain_expiry) ?? 99) <= 30 ? "#b3261e" : undefined }}>{daysLeft(project.domain_expiry)} days left</b></>}</td></tr>
              <tr><td>Hosting expiry</td><td>{fmtDate(project.hosting_expiry)}{daysLeft(project.hosting_expiry) !== null && <> · <b style={{ color: (daysLeft(project.hosting_expiry) ?? 99) <= 30 ? "#b3261e" : undefined }}>{daysLeft(project.hosting_expiry)} days left</b></>}</td></tr>
            </tbody></table>
            {((daysLeft(project.domain_expiry) ?? 99) <= 30 || (daysLeft(project.hosting_expiry) ?? 99) <= 30) &&
              <p className="authError" style={{ marginTop: 14 }}>⚠ Renewal is near — please contact Menova support so your website stays online.</p>}
          </article>
        ))}

        {tab === "Settings" && (
          <article className="card dashCard">
            <h3>Business settings</h3>
            <form onSubmit={saveSettings} className="authForm dashForm">
              <label>Business name<input required value={sName} onChange={(e) => setSName(e.target.value)} /></label>
              <label>Phone<input value={sPhone} onChange={(e) => setSPhone(e.target.value)} placeholder="01XXXXXXXXX" /></label>
              <label>Address<input value={sAddress} onChange={(e) => setSAddress(e.target.value)} placeholder="Business address" /></label>
              <button className="btn btnAccent" disabled={saving}>{saving ? <><BrandSpinner /> Saving…</> : "Save"}</button>
            </form>
            <p className="sub left" style={{ margin: "16px 0 0" }}>Account email: {email}. Password change or account help — open a support ticket.</p>
          </article>
        )}
      </section>
    </main>
  );
}
