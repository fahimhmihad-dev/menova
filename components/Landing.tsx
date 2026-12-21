"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { Plan, SiteContent } from "@/lib/types";
import { Reveal, CountUp } from "@/components/Reveal";
import { BrandSpinner } from "@/components/BrandLoader";
import SupportChat from "@/components/SupportChat";
import ThemeToggle from "@/components/ThemeToggle";

type Lang = "en" | "bn";
const LOGOS: Record<string, string> = { bkash: "bKash", nagad: "Nagad", rocket: "Rocket", pathao: "Pathao", steadfast: "Steadfast", eps: "EPS", stripe: "Stripe", visa: "Visa / Mastercard" };
const logoKey = (x: string) => { const k = x.toLowerCase().replace(/[^a-z]/g, ""); return k in LOGOS ? k : null; };
function LogoChip({ name }: { name: string }) {
  const k = logoKey(name);
  return k ? <span className="logoChip"><img src={`/brand/${k}.webp`} alt={LOGOS[k]} loading="lazy" /></span> : <span>{name}</span>;
}
type Modal = null | "video" | "signup" | "login" | "contact" | "guide";

/* Hero storefront product icons (inline SVG, stroke style) */
const HV_ICONS: Record<string, ReactNode> = {
  shirt: <><path d="M8.5 3.5 3 7l2.2 3.2L7 9v11.5h10V9l1.8 1.2L21 7l-5.5-3.5a3.2 3.2 0 0 1-7 0Z" /><path d="M7 15h10" /></>,
  buds: <><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="2.8" y="13.5" width="4.4" height="7" rx="2.2" /><rect x="16.8" y="13.5" width="4.4" height="7" rx="2.2" /><path d="M19 20.5a3 3 0 0 1-3 1.5h-2" /></>,
  bag: <><path d="M5 8h14l-1.2 12.5H6.2L5 8Z" /><path d="M8.5 10V6.5a3.5 3.5 0 0 1 7 0V10" /></>,
  watch: <><rect x="7" y="6.5" width="10" height="11" rx="3" /><path d="M10 6.5 10.6 3h2.8L14 6.5M10 17.5l.6 3.5h2.8l.6-3.5M12 9.5V12l1.8 1.2" /></>,
  cart: <><circle cx="9.5" cy="20" r="1.4" /><circle cx="17.5" cy="20" r="1.4" /><path d="M2.5 3.5h2.2l2.5 12h10.6l2-8.5H6" /></>,
  check: <path d="m4.5 12.5 5 5 10-11" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></>,
  box: <><path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5v-9Z" /><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" /></>,
  palette: <><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-1 2-2.1 0-1.2 1-2 2.3-2H18a3.5 3.5 0 0 0 3.5-3.5C21.5 7.4 17.2 3.5 12 3.5Z" /><circle cx="7.5" cy="10.5" r="1" fill="currentColor" stroke="none" /><circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none" /><circle cx="16.5" cy="10.5" r="1" fill="currentColor" stroke="none" /></>,
  cardPay: <><rect x="2.8" y="5.5" width="18.4" height="13" rx="2.5" /><path d="M2.8 10h18.4M6 15h4" /></>,
  truck: <><path d="M2.8 6.5h11v11h-11zM13.8 10h4l3.4 3.6v3.9h-7.4" /><circle cx="6.8" cy="17.8" r="1.9" /><circle cx="17.2" cy="17.8" r="1.9" /></>,
  tag: <><path d="M3.5 3.5H12l8.5 8.5-8.5 8.5L3.5 12V3.5Z" /><circle cx="8" cy="8" r="1.4" /></>,
  chev: <path d="m6 9.5 6 6 6-6" />,
};
function HvIcon({ name, size = 44 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{HV_ICONS[name]}</svg>;
}
const HV_PRODUCTS = [
  { icon: "shirt", name: "Premium Panjabi", price: "৳1,450", old: "৳1,850", cls: "hvTileOrange" },
  { icon: "buds", name: "Wireless Earbuds", price: "৳1,999", old: "৳2,499", cls: "hvTileBlue" },
  { icon: "bag", name: "Leather Tote Bag", price: "৳850", old: "৳1,100", cls: "hvTileNavy" },
  { icon: "watch", name: "Smart Watch", price: "৳2,499", old: "৳3,199", cls: "hvTileTeal" },
];

const T = {
  en: { home: "Home", pricing: "Packages", websites: "Websites", landing: "Landing Page", custom: "Custom Site", about: "About Us", contact: "Contact us", login: "Login",
    stepsH: "Simple steps to launch your online store", stepsS: "No coding or technical skills needed. Build, customize and grow in a few steps.",
    guide: "See the full setup guide", builtH: "Built for every eCommerce business", dashH: "Your store admin. Your entire business.",
    dashS: "Orders, products and analytics for your own store — while your Menova client portal shows project progress, quote, payments and support.",
    faqEyebrow: "FAQ", faqH: "Your questions, answered", faqS: "Everything you need to know about launching and growing your store.",
    support: "Contact Support", moreQ: "See more questions", startFree: "Get a free quote", getStarted: "Get a quote", contactPrice: "Contact for price", quoteNote: "Price depends on your website project — we confirm it after discussing your requirements.",
    noCard: "Free consultation", trial: "project-based price", cancel: "No monthly subscription", popular: "Popular",
    finalH: "Everything you need to run and grow your online business", startSelling: "Start Selling", aboutEyebrow: "About Menova", whatWeDo: "What we build for you", howWeWork: "How we work", process: ["Consultation", "Design", "Development", "Review", "Live"],
    svStep: "STEP", svQuoteTitle: "Get a free quote", svQuoteSub: "Tell us about your project — no monthly fees.", svName: "Your name", svNameVal: "Rahim Fashion", svPackage: "Package", svPackageVal: "Growth package", svQuoteBtn: "Get a quote",
    svChecks: ["Design confirmed", "Payment gateway connected", "Delivery service active", "Price confirmed"],
    svProduct: "Premium Panjabi", svOrderOk: "Order confirmed", svAddCart: "Add to cart",
    hvSale: "Eid Collection 2026", hvOff: "Up to 30% off — cash on delivery", hvShop: "Shop now", hvOrder: "Order Now", hvNewOrder: "New order received", hvPaid: "bKash payment successful", hvDelivery: "Pathao delivery booked", hvSales: "Today's sales", hvJustNow: "Just now", hvStore: "Rongdhonu Fashion",
    aiNav: "Menova AI", aiEyebrow: "MENOVA AI — FREE", aiH: "Try our Menova AI", aiS: "Ask anything — business ideas, Facebook captions, product descriptions, translation and code help. Free for everyone, with a shared public quota of 500 messages a day.",
    aiCta: "Chat with Menova AI", aiQuota: "Public quota today", aiLeft: "left", aiShared: "Shared by everyone · resets at midnight",
    aiQ: "Give me an online business idea on a small budget", aiA: "Start with one product people already buy every month, sell it through a Facebook page, and take orders with bKash and cash on delivery…" },
  bn: { home: "হোম", pricing: "প্যাকেজ", websites: "ওয়েবসাইট", landing: "ল্যান্ডিং পেজ", custom: "কাস্টম সাইট", about: "আমাদের সম্পর্কে", contact: "যোগাযোগ", login: "লগইন",
    stepsH: "অনলাইন স্টোর চালুর সহজ ধাপ", stepsS: "কোডিং জানা লাগবে না। কয়েক ধাপেই স্টোর তৈরি, কাস্টমাইজ ও বড় করুন।",
    guide: "সম্পূর্ণ সেটআপ গাইড দেখুন", builtH: "প্রতিটি ই-কমার্স ব্যবসার জন্য তৈরি", dashH: "আপনার স্টোর অ্যাডমিন। পুরো ব্যবসা এক জায়গায়।",
    dashS: "আপনার নিজের স্টোরের অর্ডার, প্রোডাক্ট ও অ্যানালিটিক্স — আর Menova ক্লায়েন্ট পোর্টালে প্রজেক্টের অগ্রগতি, কোট, পেমেন্ট ও সাপোর্ট।",
    faqEyebrow: "জিজ্ঞাসা", faqH: "আপনার প্রশ্নের উত্তর", faqS: "স্টোর চালু ও বড় করা নিয়ে যা জানা দরকার।",
    support: "সাপোর্টে যোগাযোগ", moreQ: "আরো প্রশ্ন দেখুন", startFree: "ফ্রি কোট নিন", getStarted: "কোট নিন", contactPrice: "দামের জন্য যোগাযোগ করুন", quoteNote: "দাম আপনার ওয়েবসাইট প্রজেক্টের উপর নির্ভর করে — প্রয়োজন আলোচনার পর আমরা দাম জানিয়ে দেব।",
    noCard: "ফ্রি পরামর্শ", trial: "প্রজেক্টভিত্তিক দাম", cancel: "মাসিক সাবস্ক্রিপশন নেই", popular: "জনপ্রিয়",
    finalH: "অনলাইন ব্যবসা চালানো ও বড় করার সবকিছু এক জায়গায়", startSelling: "বিক্রি শুরু করুন", aboutEyebrow: "Menova সম্পর্কে", whatWeDo: "আমরা যা তৈরি করি", howWeWork: "আমরা যেভাবে কাজ করি", process: ["পরামর্শ", "ডিজাইন", "ডেভেলপমেন্ট", "রিভিউ", "লাইভ"],
    svStep: "ধাপ", svQuoteTitle: "ফ্রি কোট নিন", svQuoteSub: "আপনার প্রজেক্ট সম্পর্কে জানান — মাসিক ফি নেই।", svName: "আপনার নাম", svNameVal: "রহিম ফ্যাশন", svPackage: "প্যাকেজ", svPackageVal: "গ্রোথ প্যাকেজ", svQuoteBtn: "কোট নিন",
    svChecks: ["ডিজাইন নিশ্চিত হয়েছে", "পেমেন্ট গেটওয়ে সংযুক্ত", "ডেলিভারি সার্ভিস চালু", "দাম নিশ্চিত হয়েছে"],
    svProduct: "প্রিমিয়াম পাঞ্জাবি", svOrderOk: "অর্ডার নিশ্চিত হয়েছে", svAddCart: "কার্টে যোগ করুন",
    hvSale: "ঈদ কালেকশন ২০২৬", hvOff: "৩০% পর্যন্ত ছাড় — ক্যাশ অন ডেলিভারি", hvShop: "কিনুন", hvOrder: "অর্ডার করুন", hvNewOrder: "নতুন অর্ডার এসেছে", hvPaid: "বিকাশ পেমেন্ট সফল", hvDelivery: "পাঠাও ডেলিভারি বুক হয়েছে", hvSales: "আজকের বিক্রি", hvJustNow: "এইমাত্র", hvStore: "রংধনু ফ্যাশন",
    aiNav: "Menova AI", aiEyebrow: "MENOVA AI — ফ্রি", aiH: "আমাদের Menova AI ব্যবহার করে দেখুন", aiS: "যেকোনো কিছু জিজ্ঞাসা করুন — ব্যবসার আইডিয়া, ফেসবুক ক্যাপশন, প্রোডাক্টের বর্ণনা, অনুবাদ ও কোডের সাহায্য। সবার জন্য ফ্রি, প্রতিদিন মোট ৫০০ মেসেজের পাবলিক কোটা।",
    aiCta: "Menova AI-এর সাথে চ্যাট করুন", aiQuota: "আজকের পাবলিক কোটা", aiLeft: "বাকি", aiShared: "সবাই মিলে ব্যবহার করে · মধ্যরাতে রিসেট হয়",
    aiQ: "ছোট বাজেটে একটি অনলাইন ব্যবসার আইডিয়া দিন", aiA: "মানুষ প্রতি মাসে কেনে এমন একটি প্রোডাক্ট দিয়ে শুরু করুন, ফেসবুক পেজ থেকে বিক্রি করুন, বিকাশ ও ক্যাশ অন ডেলিভারিতে অর্ডার নিন…" },
} as const;


export default function Landing({ initial }: { initial: SiteContent }) {
  const c = initial;
  const [lang, setLang] = useState<Lang>("en");
  const [modal, setModal] = useState<Modal>(null);
  const [menu, setMenu] = useState(false);
  const [tab, setTab] = useState("Dashboard");
  const [openFaq, setOpenFaq] = useState(0);
  const [showAllFaq, setShowAllFaq] = useState(false);
  const [planPick, setPlanPick] = useState<Plan | null>(null);
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState("");
  const [aiQuota, setAiQuota] = useState<{ limit: number; remaining: number } | null>(null);
  useEffect(() => {
    fetch("/api/ai/quota").then((r) => r.json()).then((q) => {
      if (q && typeof q.remaining === "number") setAiQuota({ limit: q.limit ?? 500, remaining: q.remaining });
    }).catch(() => {});
  }, []);
  const t = T[lang];
  const accent = c.brand.accent || "#ea481d";
  const faqs = showAllFaq ? c.faqs : c.faqs.slice(0, 5);
  const plans = c.pricing.plans;
  const about = c.about;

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

  function requestQuote(plan: Plan) {
    setPlanPick(plan); setMsg(""); setModal("contact");
  }

  const nav = [
    [t.home, "#top"], [t.pricing, "#packages"], [t.websites, "#features"], [t.landing, "#dashboard"], [t.custom, "#steps"], [t.aiNav, "/ai"], [t.about, "#about"],
  ] as const;

  return (
    <div style={{ ["--accent" as string]: accent }} id="top">
      {c.brand.announcement && <div className="announce">{c.brand.announcement}</div>}
      <header className="header">
        <a className="logo" href="#top" aria-label={`${c.brand.name} — Born To Build`}>{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoImg logoFull logoLightOnly" src={c.brand.logoUrl || "/brand/logo.webp"} alt={`${c.brand.name} — Born To Build`} /><img className="logoImg logoFull logoDarkOnly" src={c.brand.logoUrl || "/brand/logo-dark.webp"} alt="" aria-hidden="true" />{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoIcon" src="/brand/icon.webp" alt="" aria-hidden="true" /></a>
        <nav className={`nav ${menu ? "open" : ""}`}>
          {nav.map(([label, href]) => <a key={href + label} href={href} onClick={() => setMenu(false)}>{label}</a>)}
        </nav>
        <div className="headRight">
          <div className="langToggle" role="group" aria-label="Language">
            <button className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>EN</button>
            <button className={lang === "bn" ? "on" : ""} onClick={() => setLang("bn")}>BN</button>
          </div>
          <ThemeToggle />
          <button className="contactLink" onClick={() => setModal("contact")}>☎ {t.contact}</button>
          <a className="btn btnAccent" href="/login">{t.login}</a>
          <button className="burger" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>☰</button>
        </div>
      </header>

      <section className="hero">
        <div className="orb orbOrange" aria-hidden /><div className="orb orbBlue" aria-hidden />
        <button className="pillBadge heroAnim" onClick={() => setModal("video")}>▶ {c.hero.badge}</button>
        <h1 className="heroAnim" style={{ animationDelay: ".12s" }}>{c.hero.titleLine1}<br />{c.hero.titleLine2} <span className="accentText">{c.hero.accentWord}</span></h1>
        <p className="heroAnim" style={{ animationDelay: ".24s" }}>{c.hero.subtitle}</p>
        <button className="btn btnBlack btnLg heroAnim" style={{ animationDelay: ".36s" }} onClick={() => { setPlanPick(null); setMsg(""); setModal("contact"); }}>{c.hero.cta} <span className="dot" /></button>
        <div className="heroVisual heroAnim" style={{ animationDelay: ".5s" }} role="img" aria-label={lang === "bn" ? "Menova দিয়ে তৈরি অনলাইন স্টোরের উদাহরণ" : "Example online store built with Menova"}>
          <div className="storeWindow" aria-hidden="true">
            <div className="browserBar"><span className="bDots"><i /><i /><i /></span><span className="urlPill">🔒 rongdhonu.com.bd</span><span className="bSpacer" /></div>
            <div className="storeHead">
              <b><span className="storeMark">R</span>{t.hvStore}</b>
              <span className="storeNav"><span>Home</span><span>Shop</span><span>Offers</span><span>Contact</span></span>
              <span className="storeCart"><HvIcon name="cart" size={19} /><em>2</em></span>
            </div>
            <div className="storeBanner">
              <div><strong>{t.hvSale}</strong><small>{t.hvOff}</small></div>
              <span className="shopPill">{t.hvShop} →</span>
            </div>
            <div className="hvGrid">
              {HV_PRODUCTS.map((p) => (
                <div className="hvCard" key={p.name}>
                  <div className={`hvTile ${p.cls}`}><HvIcon name={p.icon} /></div>
                  <b>{p.name}</b>
                  <span className="hvPrice">{p.price} <s>{p.old}</s></span>
                  <span className="hvOrder">{t.hvOrder}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="phoneMock" aria-hidden="true">
            <span className="phoneNotch" />
            <div className="phoneHead"><span className="storeMark">R</span><b>{t.hvStore}</b><span className="storeCart"><HvIcon name="cart" size={15} /><em>2</em></span></div>
            <div className="phoneBanner"><strong>{t.hvSale}</strong><small>{t.hvOff}</small></div>
            <div className="phoneGrid">
              {HV_PRODUCTS.slice(0, 2).map((p) => (
                <div className="phoneCard" key={p.name}>
                  <div className={`hvTile ${p.cls}`}><HvIcon name={p.icon} size={30} /></div>
                  <b>{p.name}</b><span className="hvPrice">{p.price}</span>
                </div>
              ))}
            </div>
            <div className="phoneNav"><span className="on">⌂</span><span>▦</span><span>🛒</span><span>◉</span></div>
          </div>

          <div className="hvNote hvNoteOrder" aria-hidden="true">
            <span className="hvNoteIcon hvNoteGreen"><HvIcon name="check" size={17} /></span>
            <span><b>{t.hvNewOrder}</b><small>৳1,250 · {t.hvJustNow}</small></span>
          </div>
          <div className="hvNote hvNoteBkash" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/bkash.webp" alt="" />
            <span><b>{t.hvPaid}</b><small>৳1,250 · {t.hvJustNow}</small></span>
          </div>
          <div className="hvNote hvNotePathao" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/pathao.webp" alt="" />
            <span><b>{t.hvDelivery}</b><small>Dhaka · {t.hvJustNow}</small></span>
          </div>
          <div className="hvKpi" aria-hidden="true">
            <span><small>{t.hvSales}</small><b>৳48,250</b></span>
            <span className="hvBars">{[35, 55, 42, 70, 58, 86, 95].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</span>
          </div>
        </div>
      </section>

      <section className="section" id="steps">
        <Reveal><h2>{t.stepsH}</h2></Reveal><p className="sub">{t.stepsS}</p>
        <div className="grid3 stepsGrid">{c.steps.map((s, i) => { const v = i % 3; return (
          <Reveal key={i} delay={i * 120}><article className="card stepCard">
            <div className={`stepVisual stepVisual${v + 1}`} aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={`stepBg stepBg${v + 1}`} src="/brand/auth-bg.webp" alt="" loading="lazy" />
              {v === 0 && (
                <div className="svCard svQuote">
                  <span className="bDots"><i /><i /><i /></span>
                  <b>{t.svQuoteTitle}</b><small>{t.svQuoteSub}</small>
                  <span className="svField"><em><HvIcon name="user" size={15} />{t.svName}</em><span className="svInput">{t.svNameVal}<i className="svCaret" /></span></span>
                  <span className="svField"><em><HvIcon name="box" size={15} />{t.svPackage}</em><span className="svInput svSelect">{t.svPackageVal}<HvIcon name="chev" size={15} /></span></span>
                  <span className="svBtn">{t.svQuoteBtn} →</span>
                </div>
              )}
              {v === 1 && (
                <div className="svChecks">
                  {t.svChecks.map((label, ci) => (
                    <span className="svCheck" key={label} style={{ animationDelay: `${ci * 1.15}s` }}>
                      <span className={`svCheckIcon svCheckIcon${ci + 1}`}><HvIcon name={["palette", "cardPay", "truck", "tag"][ci]} size={17} /></span>
                      {label}
                      <span className="svCheckTick"><HvIcon name="check" size={13} /></span>
                    </span>
                  ))}
                </div>
              )}
              {v === 2 && (<>
                <span className="svSalesChip"><small>{t.hvSales}</small><b>৳48,250</b></span>
                <div className="svCard svOrder">
                  <span className="bDots"><i /><i /><i /></span>
                  <span className="svProduct">
                    <span className="hvTile hvTileOrange svProductTile"><HvIcon name="shirt" size={34} /></span>
                    <span className="svProductMeta"><b>{t.svProduct}</b><span className="hvPrice">৳1,450 <s>৳1,850</s></span>
                      <span className="svStars">★★★★★</span></span>
                    <span className="svOrderOk"><HvIcon name="check" size={13} />{t.svOrderOk}</span>
                  </span>
                  <span className="svBtn">{t.svAddCart}</span>
                </div>
              </>)}
            </div>
            <div className="stepBody"><span className="stepEyebrow">{t.svStep} {String(i + 1).padStart(2, "0")}<i /></span><h3>{s.title}</h3><p>{s.text}</p></div>
          </article></Reveal>); })}</div>
        <button className="textLink" onClick={() => setModal("guide")}>{t.guide} →</button>
        <div className="stats">{c.stats.map((s, i) => <Reveal key={i} delay={i * 130}><strong><CountUp value={s.value} /></strong><span>{s.label}</span></Reveal>)}</div>
      </section>

      <section className="section" id="features">
        <Reveal><h2>{t.builtH}</h2></Reveal><p className="sub">{c.features.rightText}</p>
        <div className="bento">
          <Reveal><article className="card big" style={{ height: "100%" }}><h3>{c.features.leftTitle}</h3><p>{c.features.leftText}</p>
            <div className="chips">{c.features.integrations.slice(0, 4).map((x) => <LogoChip key={x} name={x} />)}</div></article></Reveal>
          <Reveal delay={140}><article className="card big" style={{ height: "100%" }}><h3>{c.features.rightTitle}</h3><p>{c.features.rightText}</p>
            <div className="tiles">{c.features.integrations.map((x) => <LogoChip key={x} name={x} />)}</div></article></Reveal>
        </div>
        <div className="marquee" role="img" aria-label="Payment and courier integrations: bKash, Nagad, Rocket, Pathao, Steadfast, EPS, Stripe, Visa"><div className="marqueeTrack">
          {[...Object.keys(LOGOS), ...Object.keys(LOGOS)].map((k, i) => <span className="logoCard" key={i} aria-hidden={i >= 8}><img src={`/brand/${k}.webp`} alt={i < 8 ? LOGOS[k] : ""} loading="lazy" /></span>)}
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
        <button className="btn btnBlack btnLg" onClick={() => { setPlanPick(null); setMsg(""); setModal("contact"); }}>{t.startFree}</button>
        <p className="reassure">✓ {t.noCard} &nbsp; ✓ {t.trial} &nbsp; ✓ {t.cancel}</p>
      </section>

      <section className="section" id="packages"><span id="pricing" />
        <Reveal><h2>{c.pricing.heading}</h2></Reveal><p className="sub">{c.pricing.sub}</p>
        <div className="plans">
          {plans.map((plan, pi) => (
            <Reveal key={plan.id} delay={pi * 110}><article className={`plan ${plan.popular ? "popular" : ""}`} style={{ height: "100%" }}>
              {plan.popular && <span className="popBadge">{t.popular}</span>}
              <h3>{plan.name}</h3><p>{plan.description}</p>
              <div className="price">{t.contactPrice}</div>
              <small>{t.quoteNote}</small>
              <ul>{plan.features.map((f) => <li key={f}>✓ {f}</li>)}</ul>
              <button className={`btn ${plan.popular ? "btnAccent" : "btnOutline"}`} onClick={() => requestQuote(plan)}>
                {t.getStarted}</button>
            </article></Reveal>))}
        </div>
      </section>

      {about && <section className="section aboutWrap" id="about">
        <div className="aboutGrid">
          <Reveal><div className="aboutVisual">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/auth-bg.webp" alt="" loading="lazy" />
          </div></Reveal>
          <Reveal delay={120}><div className="aboutText">
            <span className="eyebrow">{t.aboutEyebrow}</span>
            <h2>{lang === "bn" ? about.headingBn : about.heading}</h2>
            <p>{lang === "bn" ? about.bodyBn : about.body}</p>
            <h3>{t.whatWeDo}</h3>
            <ul className="aboutServices">{(lang === "bn" ? about.servicesBn : about.services).map((s) => <li key={s}>✓ {s}</li>)}</ul>
            <button className="btn btnAccent btnLg" onClick={() => { setPlanPick(null); setMsg(""); setModal("contact"); }}>{t.startFree}</button>
            <p className="reassure">✓ {t.noCard} &nbsp; ✓ {t.trial} &nbsp; ✓ {t.cancel}</p>
          </div></Reveal>
        </div>
        <div className="aboutProcess" aria-label={t.howWeWork}>
          <h3>{t.howWeWork}</h3>
          <ol>{t.process.map((p, i) => <li key={p}><span>{i + 1}</span>{p}</li>)}</ol>
        </div>
        <div className="grid3 aboutValues">
          {about.values.map((v, i) => <Reveal key={v.title} delay={i * 110}><article className="card" style={{ height: "100%" }}>
            <h3>{lang === "bn" ? v.titleBn : v.title}</h3><p>{lang === "bn" ? v.textBn : v.text}</p></article></Reveal>)}
        </div>
      </section>}


      <section className="section aiPromoWrap" id="menova-ai">
        <Reveal><div className="aiPromo">
          <div className="aiPromoText">
            <span className="eyebrow">{t.aiEyebrow}</span>
            <h2>{t.aiH}</h2>
            <p>{t.aiS}</p>
            <div className="aiPromoActions">
              <a className="btn btnAccent btnLg" href="/ai">{t.aiCta} →</a>
              <span className="aiQuotaPill"><span className="aiQuotaLabel">{t.aiQuota}</span><b>{aiQuota ? `${aiQuota.remaining} / ${aiQuota.limit}` : "… / 500"} {t.aiLeft}</b></span>
            </div>
            <p className="aiPromoNote">{t.aiShared}</p>
          </div>
          <div className="aiPromoChat" aria-hidden="true">
            <div className="aiPromoChatHead">{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/brand/icon.webp" alt="" width={28} height={28} /><b>Menova AI</b><span className="aiOnlineDot" /></div>
            <div className="aiPromoUser">{t.aiQ}</div>
            <div className="aiPromoAnswer">{t.aiA}</div>
            <div className="aiPromoComposer"><span>{lang === "bn" ? "যেকোনো কিছু জিজ্ঞাসা করুন…" : "Ask anything…"}</span><i>↑</i></div>
          </div>
        </div></Reveal>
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
          <button className="btn btnAccent btnLg" onClick={() => { setPlanPick(null); setMsg(""); setModal("contact"); }}>{t.startFree}</button></div>
        <div className="nodes">{["Track orders automatically", "Real-time sales reports", "Manage customers & visitors", "Sync courier delivery"].map((n) => <span key={n}><i className="nodeDot" />{n}</span>)}<div className="flowLine" aria-hidden /></div>
      </section>

      <footer className="footer">
        <div className="footGrid">
          <div><a className="logo" href="#top">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoImg logoLightOnly" src={c.brand.logoUrl || "/brand/logo.webp"} alt={`${c.brand.name} — Born To Build`} /><img className="logoImg logoDarkOnly" src={c.brand.logoUrl || "/brand/logo-dark.webp"} alt="" aria-hidden="true" /></a>
            <p>Get growth tips for your online store, once a month. No spam.</p>
            <form className="newsForm" onSubmit={(e) => { e.preventDefault(); submitLead("newsletter", e.currentTarget); }}>
              <input name="email" type="email" required placeholder="Your email" aria-label="Email address" /><button className="btn btnBlack" disabled={!!sending}>{sending === "newsletter" ? <><BrandSpinner /> Sending…</> : "Subscribe"}</button></form>
            {msg && <p className="formMsg"><span className="successCheck">✓</span>{msg}</p>}</div>
          <div><h4>Company</h4>{nav.map(([l, h]) => <a key={l} href={h}>{l}</a>)}</div>
          <div><h4>Resources</h4><button onClick={() => setModal("guide")}>Store Setup Guide</button><a href="#faq">Help Center / FAQ</a><a href="#features">Features</a><a href="#dashboard">Dashboard</a></div>
          <div><h4>Company Details</h4><p>{c.footer.address}</p><p><a href={`tel:${c.footer.phone.replace(/[^+\d]/g, "")}`}>{c.footer.phone}</a></p><p><a href={`mailto:${c.footer.email}`}>{c.footer.email}</a></p>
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
              <><h3>{modal === "signup" ? "Get a free consultation" : planPick ? t.getStarted : t.contact}</h3>
              {planPick && <p className="sub left">Package: <b>{planPick.name}</b> — {t.contactPrice}. {t.quoteNote}</p>}
              <p className="sub left">📞 <a href={`tel:${c.footer.phone.replace(/[^+\d]/g, "")}`}>{c.footer.phone}</a> · ✉️ <a href={`mailto:${c.footer.email}`}>{c.footer.email}</a></p>
              <form className="form" onSubmit={(e) => { e.preventDefault(); submitLead(modal, e.currentTarget); }}>
                <input name="name" placeholder="Your name" required aria-label="Your name" />
                <input name="email" type="email" placeholder="Email" required aria-label="Email" />
                <input name="phone" placeholder="Phone / WhatsApp" aria-label="Phone or WhatsApp" />
                {modal === "contact" && <textarea name="message" placeholder="Tell us about your website project" rows={4} aria-label="Your message" defaultValue={planPick ? `I am interested in the ${planPick.name} package. My website project: ` : ""} />}
                <button className="btn btnAccent btnLg" disabled={!!sending}>{sending ? <><BrandSpinner /> Sending…</> : modal === "signup" ? t.startFree : "Send message"}</button>
                {msg && <p className="formMsg"><span className="successCheck">✓</span>{msg}</p>}
              </form></>)}
          </div>
        </div>
      )}
    </div>
  );
}
