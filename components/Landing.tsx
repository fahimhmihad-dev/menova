"use client";

import { useMemo, useState } from "react";
import type { Plan, SiteContent } from "@/lib/types";
import { Reveal, CountUp } from "@/components/Reveal";
import { BrandSpinner } from "@/components/BrandLoader";
import SupportChat from "@/components/SupportChat";

type Lang = "en" | "bn";
type Modal = null | "video" | "signup" | "login" | "contact" | "guide";
type Duration = 1 | 3 | 6 | 12;

const T = {
  en: { home: "Home", pricing: "Pricing", websites: "Websites", landing: "Landing Page", custom: "Custom Site", about: "About Us", contact: "Contact us", login: "Login",
    stepsH: "Simple steps to launch your online store", stepsS: "No coding or technical skills needed. Build, customize and grow in a few steps.",
    guide: "See the full setup guide", builtH: "Built for every eCommerce business", dashH: "One dashboard. Your entire business.",
    dashS: "Track orders, automate workflows, manage products and monitor analytics from one intelligent dashboard.",
    faqEyebrow: "FAQ", faqH: "Your questions, answered", faqS: "Everything you need to know about launching and growing your store.",
    support: "Contact Support", moreQ: "See more questions", startFree: "Start for free", getStarted: "Get Started",
    noCard: "No credit card required", trial: "free trial", cancel: "Cancel anytime", popular: "Popular", month: "/Month",
    durations: { 1: "Monthly", 3: "3 Month", 6: "6 Month", 12: "Yearly" } as Record<Duration, string>,
    finalH: "Everything you need to run and grow your online business", startSelling: "Start Selling" },
  bn: { home: "হোম", pricing: "প্রাইসিং", websites: "ওয়েবসাইট", landing: "ল্যান্ডিং পেজ", custom: "কাস্টম সাইট", about: "আমাদের সম্পর্কে", contact: "যোগাযোগ", login: "লগইন",
    stepsH: "অনলাইন স্টোর চালুর সহজ ধাপ", stepsS: "কোডিং জানা লাগবে না। কয়েক ধাপেই স্টোর তৈরি, কাস্টমাইজ ও বড় করুন।",
    guide: "সম্পূর্ণ সেটআপ গাইড দেখুন", builtH: "প্রতিটি ই-কমার্স ব্যবসার জন্য তৈরি", dashH: "এক ড্যাশবোর্ডেই পুরো ব্যবসা।",
    dashS: "অর্ডার, প্রোডাক্ট, অ্যানালিটিক্স — সব এক স্মার্ট ড্যাশবোর্ড থেকে পরিচালনা করুন।",
    faqEyebrow: "জিজ্ঞাসা", faqH: "আপনার প্রশ্নের উত্তর", faqS: "স্টোর চালু ও বড় করা নিয়ে যা জানা দরকার।",
    support: "সাপোর্টে যোগাযোগ", moreQ: "আরো প্রশ্ন দেখুন", startFree: "ফ্রি শুরু করুন", getStarted: "শুরু করুন",
    noCard: "ক্রেডিট কার্ড লাগবে না", trial: "ফ্রি ট্রায়াল", cancel: "যেকোনো সময় বাতিল", popular: "জনপ্রিয়", month: "/মাস",
    durations: { 1: "মাসিক", 3: "৩ মাস", 6: "৬ মাস", 12: "বাৎসরিক" } as Record<Duration, string>,
    finalH: "অনলাইন ব্যবসা চালানো ও বড় করার সবকিছু এক জায়গায়", startSelling: "বিক্রি শুরু করুন" },
} as const;

const bnNum = (n: number) => n.toLocaleString("en-IN");
const DISCOUNT: Record<Duration, number> = { 1: 0, 3: 0.07, 6: 0.1, 12: 0.17 };

function priceFor(plan: Plan, d: Duration) {
  const total = Math.round(plan.monthlyBdt * d * (1 - DISCOUNT[d]));
  return { total, perMonth: d ? Math.round(total / d) : 0, save: plan.monthlyBdt * d - total };
}

export default function Landing({ initial }: { initial: SiteContent }) {
  const c = initial;
  const [lang, setLang] = useState<Lang>("en");
  const [modal, setModal] = useState<Modal>(null);
  const [menu, setMenu] = useState(false);
  const [tab, setTab] = useState("Dashboard");
  const [duration, setDuration] = useState<Duration>(1);
  const [openFaq, setOpenFaq] = useState(0);
  const [showAllFaq, setShowAllFaq] = useState(false);
  const [planPick, setPlanPick] = useState<Plan | null>(null);
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState("");
  const t = T[lang];
  const accent = c.brand.accent || "#ea481d";
  const faqs = showAllFaq ? c.faqs : c.faqs.slice(0, 5);
  const plans = useMemo(() => (duration === 1 ? c.pricing.plans : c.pricing.plans.filter((p) => p.monthlyBdt > 0)), [c, duration]);

  async function submitLead(kind: string, form: HTMLFormElement) {
    if (sending) return;
    setSending(kind);
    try {
      const fd = new FormData(form);
      const body = Object.fromEntries(fd.entries());
      const res = await fetch("/api/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, kind, plan: planPick?.name }) });
      if (res.ok) { setMsg("ধন্যবাদ! আমরা শীঘ্রই যোগাযোগ করব। / Thank you — we will contact you soon."); form.reset(); }
      else setMsg("Something went wrong. Please check your email and try again.");
    } catch { setMsg("Something went wrong. Please check your email and try again."); }
    finally { setSending(""); }
  }

  async function checkout(plan: Plan) {
    setPlanPick(plan); setModal("signup");
  }

  const nav = [
    [t.home, "#top"], [t.pricing, "#pricing"], [t.websites, "#features"], [t.landing, "#dashboard"], [t.custom, "#steps"], [t.about, "#faq"],
  ] as const;

  return (
    <div style={{ ["--accent" as string]: accent }} id="top">
      {c.brand.announcement && <div className="announce">{c.brand.announcement}</div>}
      <header className="header">
        <a className="logo" href="#top" aria-label={`${c.brand.name} — Born To Build`}>{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoImg logoFull" src={c.brand.logoUrl || "/brand/logo.webp"} alt={`${c.brand.name} — Born To Build`} />{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoIcon" src="/brand/icon.webp" alt="" aria-hidden="true" /></a>
        <nav className={`nav ${menu ? "open" : ""}`}>
          {nav.map(([label, href]) => <a key={href + label} href={href} onClick={() => setMenu(false)}>{label}</a>)}
        </nav>
        <div className="headRight">
          <div className="langToggle" role="group" aria-label="Language">
            <button className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>EN</button>
            <button className={lang === "bn" ? "on" : ""} onClick={() => setLang("bn")}>BN</button>
          </div>
          <button className="contactLink" onClick={() => setModal("contact")}>☎ {t.contact}</button>
          <a className="btn btnAccent" href="/admin">{t.login}</a>
          <button className="burger" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>☰</button>
        </div>
      </header>

      <section className="hero">
        <div className="orb orbOrange" aria-hidden /><div className="orb orbBlue" aria-hidden />
        <button className="pillBadge heroAnim" onClick={() => setModal("video")}>▶ {c.hero.badge}</button>
        <h1 className="heroAnim" style={{ animationDelay: ".12s" }}>{c.hero.titleLine1}<br />{c.hero.titleLine2} <span className="accentText">{c.hero.accentWord}</span></h1>
        <p className="heroAnim" style={{ animationDelay: ".24s" }}>{c.hero.subtitle}</p>
        <button className="btn btnBlack btnLg heroAnim" style={{ animationDelay: ".36s" }} onClick={() => { setPlanPick(null); setModal("signup"); }}>{c.hero.cta} <span className="dot" /></button>
        <div className="dashFloat heroAnim" style={{ animationDelay: ".5s" }}><div className="dashMock">
          <aside><b>{c.brand.name}</b>{["Dashboard", "Orders", "Products", "Customers", "Analytics", "Settings"].map((x) => <span key={x} className={x === "Dashboard" ? "on" : ""}>{x}</span>)}</aside>
          <div className="dashMain">
            <div className="kpis">{[["Today's sales", "৳48,250"], ["Orders", "132"], ["Products", "486"], ["Visitors", "3,204"]].map(([k, v]) => <div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
            <div className="chart">{[35, 55, 42, 70, 58, 86, 64, 95].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div>
          </div>
          <div className="floatChips">{["bKash", "Nagad", "Pathao", "Steadfast"].map((x) => <span key={x}>{x}</span>)}</div>
        </div></div>
      </section>

      <section className="section" id="steps">
        <Reveal><h2>{t.stepsH}</h2></Reveal><p className="sub">{t.stepsS}</p>
        <div className="grid3">{c.steps.map((s, i) => <Reveal key={i} delay={i * 120}><article className="card" style={{ height: "100%" }}><span className="stepNum">{i + 1}</span><h3>{s.title}</h3><p>{s.text}</p></article></Reveal>)}</div>
        <button className="textLink" onClick={() => setModal("guide")}>{t.guide} →</button>
        <div className="stats">{c.stats.map((s, i) => <Reveal key={i} delay={i * 130}><strong><CountUp value={s.value} /></strong><span>{s.label}</span></Reveal>)}</div>
      </section>

      <section className="section" id="features">
        <Reveal><h2>{t.builtH}</h2></Reveal><p className="sub">{c.features.rightText}</p>
        <div className="bento">
          <Reveal><article className="card big" style={{ height: "100%" }}><h3>{c.features.leftTitle}</h3><p>{c.features.leftText}</p>
            <div className="chips">{c.features.integrations.slice(0, 4).map((x) => <span key={x}>{x}</span>)}</div></article></Reveal>
          <Reveal delay={140}><article className="card big" style={{ height: "100%" }}><h3>{c.features.rightTitle}</h3><p>{c.features.rightText}</p>
            <div className="tiles">{c.features.integrations.map((x) => <span key={x}>{x}</span>)}</div></article></Reveal>
        </div>
        <div className="marquee" aria-hidden><div className="marqueeTrack">
          {[...c.features.integrations, ...c.features.integrations].map((x, i) => <span key={i}>{x}</span>)}
        </div></div>
      </section>

      <section className="section" id="dashboard">
        <Reveal><h2>{t.dashH}</h2></Reveal><p className="sub">{t.dashS}</p>
        <div className="tabs">{["Dashboard", "Orders", "Products", "Analytics", "Customize theme"].map((x) =>
          <button key={x} className={tab === x ? "on" : ""} onClick={() => setTab(x)}>{x}</button>)}</div>
        <div className="tabPanel" key={tab}>
          <h3>{tab}</h3>
          {tab === "Orders" && <ul className="rows">{["#1042 — Dhaka — ৳2,450 — Delivered", "#1041 — Chattogram — ৳1,890 — Shipped", "#1040 — Khulna — ৳3,120 — Processing"].map((r) => <li key={r}>{r}</li>)}</ul>}
          {tab === "Products" && <ul className="rows">{["Premium Panjabi — ৳1,450 — In stock", "Wireless Earbuds — ৳1,999 — In stock", "Cotton T-shirt — ৳650 — Low stock"].map((r) => <li key={r}>{r}</li>)}</ul>}
          {tab === "Analytics" && <div className="chart tall">{[40, 62, 50, 78, 66, 92, 74, 100].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div>}
          {tab === "Customize theme" && <div className="themeRow">{["#ea481d", "#1c73a4", "#0f2f4a", "#16a34a", "#111827"].map((col) => <span key={col} style={{ background: col }} />)}<p>Pick brand colors, fonts and layout — no code needed.</p></div>}
          {tab === "Dashboard" && <div className="kpis">{[["Sales", "৳48,250"], ["Orders", "132"], ["Conversion", "3.8%"], ["Visitors", "3,204"]].map(([k, v]) => <div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>}
        </div>
        <div className="grid3 benefits">
          {[["Everything at a glance", "Real-time sales, products and store performance in one place."],
            ["Simpler operations", "Orders, inventory and delivery updates without manual chasing."],
            ["Tools to grow faster", "Marketing, analytics and automation built for modern merchants."]].map(([h, p]) =>
            <Reveal key={h}><article><h3>{h}</h3><p>{p}</p></article></Reveal>)}
        </div>
        <button className="btn btnBlack btnLg" onClick={() => setModal("signup")}>{t.startFree}</button>
        <p className="reassure">✓ {t.noCard} &nbsp; ✓ {c.brand.trialDays}-day {t.trial} &nbsp; ✓ {t.cancel}</p>
      </section>

      <section className="section" id="pricing">
        <Reveal><h2>{c.pricing.heading}</h2></Reveal><p className="sub">{c.pricing.sub}</p>
        <div className="duration">{([1, 3, 6, 12] as Duration[]).map((d) =>
          <button key={d} className={duration === d ? "on" : ""} onClick={() => setDuration(d)}>{t.durations[d]}</button>)}</div>
        <div className="plans">
          {plans.map((plan, pi) => { const p = priceFor(plan, duration); return (
            <Reveal key={plan.id} delay={pi * 110}><article className={`plan ${plan.popular ? "popular" : ""}`} style={{ height: "100%" }}>
              {plan.popular && <span className="popBadge">{t.popular}</span>}
              <h3>{plan.name}</h3><p>{plan.description}</p>
              {plan.monthlyBdt === 0 ? <><div className="price">Free</div><small>{c.brand.trialDays} days trial</small></>
              : <><div className="price">৳{bnNum(p.perMonth)}<small>{t.month}</small></div>
                  <small>or ${plan.usd} by card (USD){duration > 1 && <> · ৳{bnNum(p.total)} billed</>}</small>
                  {p.save > 0 && <span className="saveBadge">Save ৳{bnNum(p.save)}</span>}</>}
              <ul>{plan.features.map((f) => <li key={f}>✓ {f}</li>)}</ul>
              <button className={`btn ${plan.popular ? "btnAccent" : "btnOutline"}`} onClick={() => checkout(plan)}>
                {plan.monthlyBdt === 0 ? t.startFree : t.getStarted}</button>
            </article></Reveal>); })}
        </div>
      </section>

      <section className="section faqWrap" id="faq">
        <div className="faqLeft"><span className="eyebrow">{t.faqEyebrow}</span><h2>{t.faqH}</h2><p className="sub left">{t.faqS}</p>
          <button className="btn btnBlack" onClick={() => setModal("contact")}>{t.support}</button></div>
        <div className="faqList">
          {faqs.map((f, i) => (
            <div className={`faqItem ${openFaq === i ? "open" : ""}`} key={i}>
              <button onClick={() => setOpenFaq(openFaq === i ? -1 : i)} aria-expanded={openFaq === i}>{f.q}<span aria-hidden>+</span></button>
              <div className="faqBody"><div><p>{f.a}</p></div></div>
            </div>))}
          {c.faqs.length > 5 && !showAllFaq && <button className="textLink" onClick={() => setShowAllFaq(true)}>{t.moreQ}</button>}
        </div>
      </section>

      <section className="finalCta">
        <div>{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoImgDark" src="/brand/logo-dark.webp" alt={`${c.brand.name} — Born To Build`} style={{ marginBottom: 22 }} /><h2>{t.finalH}</h2><p>Manage products, orders, payments, delivery and marketing — all from one powerful platform.</p>
          <button className="btn btnAccent btnLg" onClick={() => setModal("signup")}>{t.startSelling}</button></div>
        <div className="nodes">{["Track orders automatically", "Real-time sales reports", "Manage customers & visitors", "Sync courier delivery"].map((n) => <span key={n}><i className="nodeDot" />{n}</span>)}<div className="flowLine" aria-hidden /></div>
      </section>

      <footer className="footer">
        <div className="footGrid">
          <div><a className="logo" href="#top">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoImg" src={c.brand.logoUrl || "/brand/logo.webp"} alt={`${c.brand.name} — Born To Build`} /></a>
            <p>Get growth tips for your online store, once a month. No spam.</p>
            <form className="newsForm" onSubmit={(e) => { e.preventDefault(); submitLead("newsletter", e.currentTarget); }}>
              <input name="email" type="email" required placeholder="Your email" aria-label="Email address" /><button className="btn btnBlack" disabled={!!sending}>{sending === "newsletter" ? <><BrandSpinner /> Sending…</> : "Subscribe"}</button></form>
            {msg && <p className="formMsg"><span className="successCheck">✓</span>{msg}</p>}</div>
          <div><h4>Company</h4>{nav.map(([l, h]) => <a key={l} href={h}>{l}</a>)}</div>
          <div><h4>Resources</h4><button onClick={() => setModal("guide")}>Store Setup Guide</button><a href="#faq">Help Center / FAQ</a><a href="#features">Features</a><a href="#dashboard">Dashboard</a></div>
          <div><h4>Company Details</h4><p>{c.footer.address}</p><p>{c.footer.phone}</p><p>{c.footer.email}</p>
            <div className="chips">{["bKash", "Nagad", "Visa", "EPS"].map((x) => <span key={x}>{x}</span>)}</div></div>
        </div>
        <div className="footBar"><span>© {new Date().getFullYear()} {c.brand.name}. All rights reserved.</span>
          <span>{[["Facebook", c.footer.facebook], ["YouTube", c.footer.youtube], ["LinkedIn", c.footer.linkedin]].filter(([, u]) => u).map(([l, u]) =>
            <a key={l} href={u} target="_blank" rel="noreferrer">{l} </a>)}</span></div>
      </footer>

      <SupportChat content={c} />

      {modal && (
        <div className="overlay" onClick={() => setModal(null)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === "Escape" && setModal(null)}>
            <button className="closeX" aria-label="Close" autoFocus onClick={() => setModal(null)}>×</button>
            {modal === "video" && <><h3>How {c.brand.name} works</h3><div className="videoBox">▶<p>Demo video coming soon — admin can add the YouTube link later.</p></div></>}
            {modal === "guide" && <><h3>Store setup guide</h3><ol className="guideList">{c.steps.map((s, i) => <li key={i}><b>{s.title}</b> — {s.text}</li>)}</ol></>}
            {(modal === "signup" || modal === "contact") && (
              <><h3>{modal === "signup" ? `Start your ${c.brand.trialDays}-day free trial` : t.contact}</h3>
              {planPick && <p className="sub left">Plan: <b>{planPick.name}</b>{planPick.monthlyBdt > 0 && <> — ৳{bnNum(planPick.monthlyBdt)}/month · EPS payment gateway coming soon</>}</p>}
              <form className="form" onSubmit={(e) => { e.preventDefault(); submitLead(modal, e.currentTarget); }}>
                <input name="name" placeholder="Your name" required aria-label="Your name" />
                <input name="email" type="email" placeholder="Email" required aria-label="Email" />
                <input name="phone" placeholder="Phone / WhatsApp" aria-label="Phone or WhatsApp" />
                {modal === "contact" && <textarea name="message" placeholder="Your message" rows={4} aria-label="Your message" />}
                <button className="btn btnAccent btnLg" disabled={!!sending}>{sending ? <><BrandSpinner /> Sending…</> : modal === "signup" ? t.startFree : "Send message"}</button>
                {msg && <p className="formMsg"><span className="successCheck">✓</span>{msg}</p>}
              </form></>)}
          </div>
        </div>
      )}
    </div>
  );
}
