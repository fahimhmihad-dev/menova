"use client";

import { useCallback, useEffect, useState } from "react";
import type { Lead, SiteContent } from "@/lib/types";
import ImageUpload from "@/components/ImageUpload";
import PasswordInput from "@/components/PasswordInput";
import BrandLoader, { BrandSpinner } from "@/components/BrandLoader";
import AdminClients from "@/components/AdminClients";
import AdminInvoice from "@/components/AdminInvoice";
import AdminAi from "@/components/AdminAi";
import ThemeToggle from "@/components/ThemeToggle";

type Tab = "overview" | "clients" | "hero" | "about" | "pricing" | "faq" | "footer" | "leads" | "invoice" | "ai" | "settings";

export default function Admin() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [content, setContent] = useState<SiteContent | null>(null);
  const [source, setSource] = useState("");
  const [leads, setLeads] = useState<Lead[]>([]);
  const [tab, setTab] = useState<Tab>("overview");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/leads");
    if (res.status === 401) { setAuthed(false); return; }
    setAuthed(true);
    const c = await (await fetch("/api/content")).json();
    setContent(c.content); setSource(c.source);
    setLeads((await res.json()).leads ?? []);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(""); setBusy("login");
    try {
      const fd = new FormData(e.currentTarget);
      const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") }) });
      if (res.ok) await load(); else setErr("Invalid email or password");
    } catch { setErr("Something went wrong. Please try again."); }
    finally { setBusy(""); }
  }

  async function save(reset = false) {
    setBusy("save"); setMsg("Saving…");
    const res = await fetch("/api/content", { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reset ? { reset: true } : { content }) });
    const data = await res.json();
    if (res.ok) { setContent(data.content); setSource(data.source); setMsg(`Saved ✓ (${data.source === "supabase" ? "Supabase" : "demo mode — add Supabase env vars for permanent storage"})`); }
    else setMsg(data.error || "Save failed");
    setBusy("");
  }

  if (authed === null) return <div className="brandRouteLoading brandRouteLoadingAdmin"><BrandLoader tagline="Born To Build · Admin" /></div>;

  if (!authed) return (
    <div className="loginWrap"><div className="loginCard"><div className="authThemeRow"><ThemeToggle /></div>
      <a className="logo" href="/">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoStacked" src="/brand/logo-stacked.webp" alt="Menova — Born To Build" /></a>
      <h1>Admin login</h1><p>Manage your Menova website content, packages, FAQ and leads.</p>
      <form className="form" onSubmit={login}>
        <input name="email" type="email" placeholder="Admin email" required />
        <PasswordInput name="password" placeholder="Password" required autoComplete="current-password" />
        {err && <p className="err">{err}</p>}
        <button className="btn btnAccent btnLg" disabled={busy === "login"}>{busy === "login" ? <><BrandSpinner /> Logging in…</> : "Login"}</button>
      </form>
    </div></div>
  );

  if (!content) return <div className="brandRouteLoading brandRouteLoadingAdmin"><BrandLoader tagline="Born To Build · Admin" /></div>;
  const c = content;
  const set = (fn: (draft: SiteContent) => void) => { const d = structuredClone(c); fn(d); setContent(d); };

  const tabs: [Tab, string][] = [["overview", "Overview"], ["clients", "Clients"], ["hero", "Hero & Stats"], ["about", "About Us"], ["pricing", "Packages"], ["faq", "FAQ"], ["footer", "Footer & Company"], ["leads", `Leads (${leads.length})`], ["invoice", "Invoice"], ["ai", "Menova AI"], ["settings", "Settings"]];

  return (
    <div className="adminWrap" style={{ ["--accent" as string]: c.brand.accent }}>
      <aside className="adminSide">
        <a className="logo" href="/">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoImgDark" src="/brand/logo-dark.webp" alt={`${c.brand.name} — Born To Build`} /></a>
        {tabs.map(([id, label]) => <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>)}
        <div className="sideThemeRow"><ThemeToggle /></div>
        <button onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); setAuthed(false); }}>Logout</button>
        <a href="/" style={{ color: "#c4cbda", padding: "11px 14px", fontWeight: 600 }}>← View website</a>
      </aside>
      <main className="adminMain">
        <h1>Admin Panel</h1>
        <p style={{ color: "var(--gray)" }}>Storage: <b>{source === "supabase" ? "Supabase ✓" : "Demo mode (add Supabase env vars in Vercel)"}</b></p>
        {msg && <p className="formMsg saveMsg" key={msg}>{msg.startsWith("Saved") && <span className="successCheck">✓</span>}{msg}</p>}
        <div className="adminTabAnim" key={tab}>

        {tab === "overview" && <div className="adminCard"><h2>Overview</h2>
          <div className="kpis">
            <div><small>Leads</small><strong>{leads.length}</strong></div>
            <div><small>Packages</small><strong>{c.pricing.plans.length}</strong></div>
            <div><small>FAQs</small><strong>{c.faqs.length}</strong></div>
            <div><small>Model</small><strong>Contact for price</strong></div>
          </div>
          <p style={{ color: "var(--gray)" }}>Edit content in the tabs, then press Save — changes appear on the landing page immediately.</p>
          <button className="btn btnAccent" disabled={busy === "save"} onClick={() => save()}>{busy === "save" ? <><BrandSpinner /> Saving…</> : "Save all changes"}</button></div>}

        {tab === "clients" && <AdminClients />}

        {tab === "hero" && <div className="adminCard"><h2>Hero</h2>
          <label>Badge<input value={c.hero.badge} onChange={(e) => set((d) => { d.hero.badge = e.target.value; })} /></label>
          <div className="row2">
            <label>Title line 1<input value={c.hero.titleLine1} onChange={(e) => set((d) => { d.hero.titleLine1 = e.target.value; })} /></label>
            <label>Title line 2<input value={c.hero.titleLine2} onChange={(e) => set((d) => { d.hero.titleLine2 = e.target.value; })} /></label>
            <label>Accent word<input value={c.hero.accentWord} onChange={(e) => set((d) => { d.hero.accentWord = e.target.value; })} /></label>
            <label>CTA label<input value={c.hero.cta} onChange={(e) => set((d) => { d.hero.cta = e.target.value; })} /></label>
          </div>
          <label>Subtitle<textarea rows={3} value={c.hero.subtitle} onChange={(e) => set((d) => { d.hero.subtitle = e.target.value; })} /></label>
          <h2>Stats (placeholder — put real numbers)</h2>
          {c.stats.map((s, i) => <div className="row2" key={i}>
            <label>Value<input value={s.value} onChange={(e) => set((d) => { d.stats[i].value = e.target.value; })} /></label>
            <label>Label<input value={s.label} onChange={(e) => set((d) => { d.stats[i].label = e.target.value; })} /></label></div>)}
          <h2>Steps</h2>
          {c.steps.map((s, i) => <div key={i} style={{ display: "grid", gap: 10 }}>
            <label>Step {i + 1} title<input value={s.title} onChange={(e) => set((d) => { d.steps[i].title = e.target.value; })} /></label>
            <label>Text<textarea rows={2} value={s.text} onChange={(e) => set((d) => { d.steps[i].text = e.target.value; })} /></label></div>)}
          <button className="btn btnAccent" disabled={busy === "save"} onClick={() => save()}>{busy === "save" ? <><BrandSpinner /> Saving…</> : "Save"}</button></div>}

        {tab === "about" && c.about && <div className="adminCard"><h2>About Us</h2>
          <div className="row2">
            <label>Heading (EN)<input value={c.about.heading} onChange={(e) => set((d) => { d.about!.heading = e.target.value; })} /></label>
            <label>Heading (BN)<input value={c.about.headingBn} onChange={(e) => set((d) => { d.about!.headingBn = e.target.value; })} /></label>
          </div>
          <label>Body (EN)<textarea rows={4} value={c.about.body} onChange={(e) => set((d) => { d.about!.body = e.target.value; })} /></label>
          <label>Body (BN)<textarea rows={4} value={c.about.bodyBn} onChange={(e) => set((d) => { d.about!.bodyBn = e.target.value; })} /></label>
          <div className="row2">
            <label>Services (EN, one per line)<textarea rows={6} value={c.about.services.join("\n")} onChange={(e) => set((d) => { d.about!.services = e.target.value.split("\n"); })} /></label>
            <label>Services (BN, one per line)<textarea rows={6} value={c.about.servicesBn.join("\n")} onChange={(e) => set((d) => { d.about!.servicesBn = e.target.value.split("\n"); })} /></label>
          </div>
          <h2>Values</h2>
          {c.about.values.map((v, i) => <div key={i} style={{ display: "grid", gap: 10 }}>
            <div className="row2">
              <label>Value {i + 1} title (EN)<input value={v.title} onChange={(e) => set((d) => { d.about!.values[i].title = e.target.value; })} /></label>
              <label>Title (BN)<input value={v.titleBn} onChange={(e) => set((d) => { d.about!.values[i].titleBn = e.target.value; })} /></label>
            </div>
            <label>Text (EN)<textarea rows={2} value={v.text} onChange={(e) => set((d) => { d.about!.values[i].text = e.target.value; })} /></label>
            <label>Text (BN)<textarea rows={2} value={v.textBn} onChange={(e) => set((d) => { d.about!.values[i].textBn = e.target.value; })} /></label>
          </div>)}
          <button className="btn btnAccent" disabled={busy === "save"} onClick={() => save()}>{busy === "save" ? <><BrandSpinner /> Saving…</> : "Save About"}</button></div>}

        {tab === "pricing" && <div className="adminCard"><h2>Packages</h2>
          <p style={{ color: "var(--gray)" }}>No monthly subscription and no prices shown on the website — price is confirmed after contact, based on the client’s website project.</p>
          <label>Heading<input value={c.pricing.heading} onChange={(e) => set((d) => { d.pricing.heading = e.target.value; })} /></label>
          {c.pricing.plans.map((p, i) => <div key={p.id} style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 18, display: "grid", gap: 12 }}>
            <div className="row2">
              <label>Name<input value={p.name} onChange={(e) => set((d) => { d.pricing.plans[i].name = e.target.value; })} /></label>
              <label>Description<input value={p.description} onChange={(e) => set((d) => { d.pricing.plans[i].description = e.target.value; })} /></label>
            </div>
            <label>Features (one per line)<textarea rows={5} value={p.features.join("\n")}
              onChange={(e) => set((d) => { d.pricing.plans[i].features = e.target.value.split("\n").filter(Boolean); })} /></label>
            <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input type="checkbox" style={{ width: "auto" }} checked={p.popular}
                  onChange={(e) => set((d) => { d.pricing.plans.forEach((x) => { x.popular = false; }); d.pricing.plans[i].popular = e.target.checked; })} /> Popular package</label>
              <button type="button" className="btn" disabled={c.pricing.plans.length <= 1}
                title={c.pricing.plans.length <= 1 ? "At least 1 package must remain" : `Delete ${p.name} package`}
                style={{ width: "auto", background: c.pricing.plans.length <= 1 ? "#e5e7eb" : "#dc2626", color: c.pricing.plans.length <= 1 ? "#6b7280" : "#fff", cursor: c.pricing.plans.length <= 1 ? "not-allowed" : "pointer" }}
                onClick={() => {
                  if (c.pricing.plans.length <= 1) return;
                  if (!window.confirm(`Delete the "${p.name}" package? This removes it from the website after you save.`)) return;
                  set((d) => {
                    const wasPopular = d.pricing.plans[i]?.popular;
                    d.pricing.plans.splice(i, 1);
                    if (wasPopular && d.pricing.plans.length > 0 && !d.pricing.plans.some((x) => x.popular)) d.pricing.plans[0].popular = true;
                  });
                }}>🗑 Delete package</button>
            </div>
            {c.pricing.plans.length <= 1 && <small style={{ color: "var(--muted)" }}>At least 1 package must remain — add another package before deleting this one.</small>}
          </div>)}
          <button type="button" className="btn btnOutline" onClick={() => set((d) => {
            d.pricing.plans.push({ id: `plan-${Date.now()}`, name: "New package", description: "Describe this package.", monthlyBdt: 0, usd: 0, popular: false, features: ["1 store"] });
          })}>+ Add package</button>
          <button className="btn btnAccent" disabled={busy === "save"} onClick={() => save()}>{busy === "save" ? <><BrandSpinner /> Saving…</> : "Save packages"}</button></div>}

        {tab === "faq" && <div className="adminCard"><h2>FAQ</h2>
          {c.faqs.map((f, i) => <div key={i} style={{ display: "grid", gap: 10 }}>
            <label>Question {i + 1}<input value={f.q} onChange={(e) => set((d) => { d.faqs[i].q = e.target.value; })} /></label>
            <label>Answer<textarea rows={3} value={f.a} onChange={(e) => set((d) => { d.faqs[i].a = e.target.value; })} /></label>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btnOutline" style={{ width: "auto" }} onClick={() => set((d) => { if (i > 0) [d.faqs[i - 1], d.faqs[i]] = [d.faqs[i], d.faqs[i - 1]]; })}>↑ Move up</button>
              <button className="btn btnOutline" style={{ width: "auto" }} onClick={() => set((d) => { d.faqs.splice(i, 1); })}>Delete</button>
            </div></div>)}
          <button className="btn btnOutline" onClick={() => set((d) => { d.faqs.push({ q: "New question?", a: "Answer…" }); })}>+ Add FAQ</button>
          <button className="btn btnAccent" disabled={busy === "save"} onClick={() => save()}>{busy === "save" ? <><BrandSpinner /> Saving…</> : "Save FAQ"}</button></div>}

        {tab === "footer" && <div className="adminCard"><h2>Footer & company</h2>
          {(["address", "phone", "email", "whatsapp", "facebook", "youtube", "linkedin"] as const).map((k) =>
            <label key={k}>{k}<input value={c.footer[k]} onChange={(e) => set((d) => { d.footer[k] = e.target.value; })} /></label>)}
          <h2>Features / integrations</h2>
          <label>Left title<input value={c.features.leftTitle} onChange={(e) => set((d) => { d.features.leftTitle = e.target.value; })} /></label>
          <label>Left text<textarea rows={2} value={c.features.leftText} onChange={(e) => set((d) => { d.features.leftText = e.target.value; })} /></label>
          <label>Integrations (comma separated)<input value={c.features.integrations.join(", ")}
            onChange={(e) => set((d) => { d.features.integrations = e.target.value.split(",").map((x) => x.trim()).filter(Boolean); })} /></label>
          <button className="btn btnAccent" disabled={busy === "save"} onClick={() => save()}>{busy === "save" ? <><BrandSpinner /> Saving…</> : "Save"}</button></div>}

        {tab === "leads" && <div className="adminCard"><h2>Leads</h2>
          {leads.length === 0 && <p style={{ color: "var(--gray)" }}>No leads yet. Newsletter, signup, contact and Support chatbot submissions will appear here.</p>}
          {leads.map((l) => <div className="leadRow" key={l.id}>
            <div><b>{l.name || l.email || l.phone || "Lead"}</b>{" "}
              {l.kind === "chatbot"
                ? <span className="leadBadge">💬 Chatbot</span>
                : <>· {l.kind}</>}
              {l.plan && <> · {l.plan}</>}<br />
              <small>
                {l.phone && <a href={`tel:${l.phone}`}>{l.phone}</a>}
                {l.email && <>{l.phone ? " · " : ""}{l.email}</>}
                {" · "}{new Date(l.created_at).toLocaleString()}
              </small>
              {l.message && <p>{l.message}</p>}</div>
            <button className="btn btnOutline" style={{ width: "auto", height: "fit-content" }}
              onClick={async () => { await fetch("/api/leads", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: l.id }) }); load(); }}>Delete</button>
          </div>)}</div>}

        {tab === "invoice" && <AdminInvoice />}

        {tab === "ai" && <AdminAi />}

        {tab === "settings" && <div className="adminCard"><h2>Site settings</h2>
          <label>Brand name<input value={c.brand.name} onChange={(e) => set((d) => { d.brand.name = e.target.value; })} /></label>
          <label>Accent color<input type="color" value={c.brand.accent} onChange={(e) => set((d) => { d.brand.accent = e.target.value; })} /></label>
          <label>Announcement bar (empty = hidden)<input value={c.brand.announcement} onChange={(e) => set((d) => { d.brand.announcement = e.target.value; })} /></label>
          <ImageUpload label="Brand logo override (empty = built-in Menova logo; any image is auto-converted to WebP)" value={c.brand.logoUrl || ""} maxDimension={1200} onChange={(url) => set((d) => { d.brand.logoUrl = url; })} />
          <h2>Support chatbot</h2>
          <label>Bot greeting message<textarea rows={3} value={c.support?.greeting || ""} onChange={(e) => set((d) => { d.support = { greeting: e.target.value, fallback: d.support?.fallback || "" }; })} /></label>
          <label>Fallback reply (when the bot has no answer — a callback form is shown)<textarea rows={3} value={c.support?.fallback || ""} onChange={(e) => set((d) => { d.support = { greeting: d.support?.greeting || "", fallback: e.target.value }; })} /></label>
          <p style={{ color: "var(--gray)" }}>The bot answers packages & price / consultation / payment / delivery (never quotes amounts) from this site's content automatically. For full AI answers, set AI_API_KEY (OpenAI-compatible) in Vercel env vars — see README.</p>
          <button className="btn btnAccent" disabled={busy === "save"} onClick={() => save()}>{busy === "save" ? <><BrandSpinner /> Saving…</> : "Save settings"}</button>
          <hr style={{ borderColor: "var(--line)" }} />
          <p style={{ color: "var(--gray)" }}>Admin password is set via Vercel env vars (ADMIN_EMAIL, ADMIN_PASSWORD_HASH). EPS payment keys go in EPS_* env vars when Fahim receives them — checkout shows “coming soon” until then.</p>
          <button className="btn btnOutline" onClick={() => { if (confirm("Reset all content to defaults?")) save(true); }}>Reset to defaults</button></div>}
        </div>
      </main>
    </div>
  );
}
