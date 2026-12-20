import type { SiteContent } from "./types";

/** Menova Support bot — built-in knowledge layer.
 *  Answers from live site content (admin edits reflect automatically),
 *  understands English + Bangla script + Banglish keywords.
 *  This is a rule-based support assistant, not a general AI. */

export interface ChatReply {
  reply: string;
  source: "knowledge" | "ai" | "fallback";
  /** When true, the UI offers a lead-capture form (name/phone/email). */
  offerLead?: boolean;
}

const bn = (n: number) => n.toLocaleString("en-IN");

function planLines(c: SiteContent): string {
  return c.pricing.plans
    .map((p) =>
      p.monthlyBdt === 0
        ? `• ${p.name} — Free (${c.brand.trialDays}-day trial)`
        : `• ${p.name} — ৳${bn(p.monthlyBdt)}/month${p.popular ? " (most popular)" : ""} — ${p.features.slice(0, 3).join(", ")}`,
    )
    .join("\n");
}

interface Rule {
  keys: string[];
  answer: (c: SiteContent) => string;
}

const RULES: Rule[] = [
  {
    keys: ["price", "pricing", "plan", "cost", "dam", "daam", "koto", "taka", "charge", "subscription", "monthly", "দাম", "কত", "প্রাইস", "প্ল্যান"],
    answer: (c) =>
      `Here are our plans:\n${planLines(c)}\n\nLonger durations save more — 3 months 7% off, 6 months 10% off, yearly 17% off. You can start with the free ${c.brand.trialDays}-day trial, no card needed.`,
  },
  {
    keys: ["trial", "free", "demo", "test", "try", "ফ্রি", "ট্রায়াল"],
    answer: (c) =>
      `Yes! Every new account starts with a free ${c.brand.trialDays}-day trial — no payment, no card, no hidden charges. Tap "Start for free" on the homepage and your store is ready in minutes.`,
  },
  {
    keys: ["bkash", "nagad", "rocket", "payment", "pay", "eps", "card", "visa", "পেমেন্ট", "বিকাশ", "নগদ", "টাকা নিব", "payment method"],
    answer: (c) => {
      const pays = c.features.integrations.filter((x) => /bkash|nagad|rocket|visa|stripe|eps/i.test(x));
      return `Your store can accept ${pays.length ? pays.join(", ") : "bKash, Nagad and card payments"} — built for Bangladesh. EPS Payment Gateway support is also being added, so customers can pay by card and mobile banking from one checkout.`;
    },
  },
  {
    keys: ["pathao", "steadfast", "courier", "delivery", "deliver", "shipping", "কুরিয়ার", "ডেলিভারি", "পাঠাও"],
    answer: (c) => {
      const couriers = c.features.integrations.filter((x) => /pathao|steadfast/i.test(x));
      return `${couriers.length ? couriers.join(" and ") : "Pathao and Steadfast"} are integrated for delivery booking and tracking sync — book parcels and follow every order from your ${c.brand.name} dashboard, no manual chasing.`;
    },
  },
  {
    keys: ["start", "begin", "how", "kivabe", "kivaba", "shuru", "suru", "open", "create", "setup", "set up", "কিভাবে", "শুরু", "খুলব"],
    answer: (c) =>
      `Getting started is easy:\n${c.steps.map((s, i) => `${i + 1}. ${s.title} — ${s.text}`).join("\n")}\n\nNo coding needed. Start your free ${c.brand.trialDays}-day trial from the homepage.`,
  },
  {
    keys: ["landing", "ল্যান্ডিং"],
    answer: (c) =>
      `Yes — ${c.brand.name} includes landing page building, so you can run focused product campaigns with your own branding, order form and payment options, all connected to the same dashboard.`,
  },
  {
    keys: ["custom", "website", "site", "domain", "কাস্টম", "ওয়েবসাইট", "ডোমেইন"],
    answer: (c) =>
      `You get a full store website with theme customization and your own custom domain on paid plans. Need something fully custom? Tell us what you have in mind and our team will help — share your name and phone below and we'll contact you.`,
  },
  {
    keys: ["feature", "ki ki", "what can", "dashboard", "order", "product", "analytics", "ফিচার", "কি কি"],
    answer: (c) =>
      `${c.brand.name} gives you one dashboard for products, orders, customers and analytics, plus: ${c.features.integrations.join(", ")}. ${c.features.leftText}`,
  },
  {
    keys: ["contact", "phone", "whatsapp", "email", "call", "যোগাযোগ", "ফোন", "নম্বর", "number"],
    answer: (c) => {
      const bits = [
        c.footer.phone && !/X{3,}/.test(c.footer.phone) ? `📞 ${c.footer.phone}` : "",
        c.footer.whatsapp ? `💬 WhatsApp: ${c.footer.whatsapp}` : "",
        c.footer.email && !c.footer.email.endsWith(".example") ? `✉️ ${c.footer.email}` : "",
        c.footer.address ? `📍 ${c.footer.address}` : "",
      ].filter(Boolean);
      return bits.length
        ? `You can reach us here:\n${bits.join("\n")}\n\nOr leave your name and phone below and we'll contact you.`
        : `Leave your name and phone below and our team will contact you shortly.`;
    },
  },
  {
    keys: ["salam", "hello", "hi", "hey", "assalamu", "হ্যালো", "সালাম"],
    answer: (c) =>
      `Wa alaikum assalam! 👋 Welcome to ${c.brand.name} Support. Ask me about pricing, the free trial, payments, delivery — or tap a topic below.`,
  },
  {
    keys: ["thank", "dhonnobad", "thanks", "ধন্যবাদ"],
    answer: () => `You're welcome! 😊 Anything else about your store? Pricing, trial, payment or delivery — just ask.`,
  },
];

export function knowledgeAnswer(message: string, c: SiteContent): ChatReply {
  const text = message.toLowerCase().trim();

  // FAQ content first — exact-ish keyword overlap with admin-edited FAQs.
  let bestFaq: { score: number; a: string } | null = null;
  for (const f of c.faqs) {
    const words = f.q.toLowerCase().replace(/[?.,!]/g, "").split(/\s+/).filter((w) => w.length > 3);
    const score = words.filter((w) => text.includes(w)).length;
    if (score >= 2 && (!bestFaq || score > bestFaq.score)) bestFaq = { score, a: f.a };
  }
  if (bestFaq) return { reply: bestFaq.a, source: "knowledge" };

  for (const rule of RULES) {
    if (rule.keys.some((k) => text.includes(k))) return { reply: rule.answer(c), source: "knowledge" };
  }

  const fallback =
    c.support?.fallback ||
    `I couldn't find an exact answer for that. Our team can help — leave your name and phone number below and we'll contact you shortly. You can also ask me about pricing, free trial, bKash/Nagad payment or Pathao/Steadfast delivery.`;
  return { reply: fallback, source: "fallback", offerLead: true };
}

export function systemPrompt(c: SiteContent): string {
  return [
    `You are "Support", the friendly support assistant on the ${c.brand.name} website (${c.brand.name} — Born To Build), an all-in-one eCommerce store-builder platform for Bangladesh businesses.`,
    `Answer briefly and helpfully in the customer's language (English, Bangla or Banglish). Never invent prices, features or contact details beyond the facts below. If unsure, offer to take their name and phone so the team can contact them.`,
    `Facts: Free trial ${c.brand.trialDays} days, no card needed. Plans:\n${planLines(c)}`,
    `Integrations: ${c.features.integrations.join(", ")}. EPS Payment Gateway support is being added.`,
    `Steps to start: ${c.steps.map((s) => s.title).join(" → ")}. No coding needed. Custom domain on paid plans.`,
    `FAQs:\n${c.faqs.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n")}`,
  ].join("\n\n");
}
