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

function packageLines(c: SiteContent): string {
  return c.pricing.plans
    .map((p) => `• ${p.name}${p.popular ? " (most popular)" : ""} — ${p.features.slice(0, 3).join(", ")}`)
    .join("\n");
}

const PRICE_ANSWER = (c: SiteContent) =>
  `Menova has no monthly subscription, so we don't show fixed prices. Our packages:\n${packageLines(c)}\n\nThe price depends on your website project. Contact us, tell us about your project, and we will discuss your requirements and inform you of the price before any work begins. Share your name, phone/WhatsApp number and a brief description of your website project here, and our team will contact you.`;

interface Rule {
  keys: string[];
  answer: (c: SiteContent) => string;
}

const RULES: Rule[] = [
  {
    keys: ["price", "pricing", "package", "plan", "cost", "dam", "daam", "koto", "taka", "charge", "subscription", "monthly", "quote", "দাম", "কত", "প্রাইস", "প্যাকেজ", "প্ল্যান"],
    answer: PRICE_ANSWER,
  },
  {
    keys: ["trial", "free", "demo", "test", "try", "consultation", "ফ্রি", "ট্রায়াল", "পরামর্শ"],
    answer: () =>
      `We offer a free consultation instead of a trial: tell us about your website project, we discuss your requirements, and then confirm a project-based price — no monthly subscription. Share your name, phone/WhatsApp number and what website you want to make here, or tap "Get a free quote" on the homepage.`,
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
      `Getting started is easy:\n${c.steps.map((s, i) => `${i + 1}. ${s.title} — ${s.text}`).join("\n")}\n\nNo coding needed. Contact us for a free consultation and a project-based quote.`,
  },
  {
    keys: ["landing", "ল্যান্ডিং"],
    answer: (c) =>
      `Yes — ${c.brand.name} includes landing page building, so you can run focused product campaigns with your own branding, order form and payment options, all connected to the same dashboard.`,
  },
  {
    keys: ["custom", "website", "site", "domain", "কাস্টম", "ওয়েবসাইট", "ডোমেইন"],
    answer: (c) =>
      `You get a full store website with theme customization and your own custom domain depending on your package and project. Need something fully custom? Tell us what you have in mind and our team will help — share your name, phone/WhatsApp number and your project idea here and we'll contact you.`,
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
        ? `You can reach us here:\n${bits.join("\n")}\n\nOr share your name, phone/WhatsApp number and your project idea here and we'll contact you.`
        : `Leave your name and phone below and our team will contact you shortly.`;
    },
  },
  {
    keys: ["salam", "hello", "hi", "hey", "assalamu", "হ্যালো", "সালাম"],
    answer: (c) =>
      `Wa alaikum assalam! 👋 Welcome to ${c.brand.name} Support. Ask me about packages & price, free consultation, payments, delivery — or tap a topic below.`,
  },
  {
    keys: ["thank", "dhonnobad", "thanks", "ধন্যবাদ"],
    answer: () => `You're welcome! 😊 Anything else about your store? Packages & price, consultation, payment or delivery — just ask.`,
  },
];

export function knowledgeAnswer(message: string, c: SiteContent): ChatReply {
  const text = message.toLowerCase().trim();

  // Pricing questions always get the project-based-quote answer — never an
  // amount, monthly figure or trial claim, whatever stored content says.
  if (/(price|pricing|package|plan|cost|dam|daam|koto|taka|charge|subscription|monthly|quote|দাম|কত|প্রাইস|প্যাকেজ|প্ল্যান)/.test(text))
    return { reply: PRICE_ANSWER(c), source: "knowledge", offerLead: true };

  // FAQ content first — exact-ish keyword overlap with admin-edited FAQs.
  let bestFaq: { score: number; a: string } | null = null;
  for (const f of c.faqs) {
    const words = f.q.toLowerCase().replace(/[?.,!]/g, "").split(/\s+/).filter((w) => w.length > 3);
    const score = words.filter((w) => text.includes(w)).length;
    if (score >= 2 && !/trial|monthly|subscription|\/month|৳\s?[\d,]+|\$\s?[\d,]+/i.test(f.q + " " + f.a) && (!bestFaq || score > bestFaq.score)) bestFaq = { score, a: f.a };
  }
  if (bestFaq) return { reply: bestFaq.a, source: "knowledge" };

  for (const rule of RULES) {
    if (rule.keys.some((k) => (k.length <= 3 ? new RegExp(`\\b${k}\\b`).test(text) : text.includes(k))))
      return { reply: rule.answer(c), source: "knowledge" };
  }

  const fallback =
    c.support?.fallback ||
    `I couldn't find an exact answer for that. Our team can help — share your name, phone/WhatsApp number and what website you want to make here and we'll contact you shortly. You can also ask me about packages & price, free consultation, bKash/Nagad payment or Pathao/Steadfast delivery.`;
  return { reply: fallback, source: "fallback", offerLead: true };
}

export function systemPrompt(c: SiteContent): string {
  return [
    `You are "Support", the friendly support assistant on the ${c.brand.name} website (${c.brand.name} — Born To Build), a website-building service for Bangladesh businesses (Menova builds the client's eCommerce website project-based; no monthly subscription; price confirmed after contact based on the project).`,
    `Answer briefly and helpfully in the customer's language (English, Bangla or Banglish). Never invent prices, features or contact details beyond the facts below. If unsure, offer to take their name and phone so the team can contact them.`,
    `LEAD CAPTURE (strict): When a customer shows interest in a package, quote, consultation or starting a project, ask for ALL THREE: (1) their name, (2) their phone/WhatsApp number, and (3) a brief description of the website project they want. Ask for any of these that are still missing. NEVER say their details are received, saved, noted or that the team will contact them based on details shared in chat — the server saves the lead and sends the confirmation itself. Until the customer shares a phone number, only say you can take their details here so the team can contact them.`,
    `BUSINESS MODEL (strict): Menova has NO monthly subscription and NO fixed/package prices shown. NEVER quote any amount, monthly price, discount or free trial — even if older content or the customer mentions one. Price is decided after contact, based on the client\u2019s website project; Menova discusses requirements first, then informs the client of the price before work begins. For any price/dam question, explain this, list the packages, and offer to take name + phone for a quote. Free consultation is available. Packages:\n${packageLines(c)}`,
    `Integrations: ${c.features.integrations.join(", ")}. EPS Payment Gateway support is being added.`,
    `Steps to start: ${c.steps.map((s) => s.title).join(" → ")}. No coding needed. Custom domain depending on package/project.`,
    `FAQs:\n${c.faqs.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n")}`,
  ].join("\n\n");
}
