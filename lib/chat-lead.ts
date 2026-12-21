/** Pure extraction of lead details from a Support chat conversation.
 *  Server-side capture in /api/chat uses this so a lead is only ever
 *  confirmed to the customer after it is actually saved. */

export interface ChatTurn { role: "user" | "assistant"; content: string }

export interface ExtractedChatLead {
  phone: string;
  name?: string;
  email?: string;
  plan?: string;
  project?: string;
}

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
export function normalizeDigits(s: string): string {
  return s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

/** Find a Bangladeshi mobile number, tolerating +880/880 prefix,
 *  spaces/dashes and Bangla digits. Returns local 01XXXXXXXXX form. */
export function findBdPhone(text: string): string | null {
  const t = normalizeDigits(text);
  const re = /(?:\+?880|0)?[\s-]?1[3-9](?:[\s-]?\d){8}\b/g;
  for (const m of t.matchAll(re)) {
    const digits = m[0].replace(/\D/g, "");
    const local = digits.startsWith("880") ? "0" + digits.slice(3) : digits;
    if (/^01[3-9]\d{8}$/.test(local)) return local;
  }
  return null;
}

const NAME_STOP = new Set([
  "i", "am", "my", "name", "is", "ami", "amar", "the", "a", "an", "and", "phone",
  "number", "whatsapp", "call", "me", "please", "hi", "hello", "salam", "thanks",
  "thank", "you", "yes", "no", "ok", "okay", "growth", "starter", "commercial",
  "enterprise", "package", "website", "store", "support", "menova",
]);

function cleanName(raw: string): string | undefined {
  const words = raw
    .replace(/[^\p{L}\s.'-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !NAME_STOP.has(w.toLowerCase()));
  if (!words.length || words.length > 4) return undefined;
  const name = words.join(" ").trim();
  if (name.length < 2 || name.length > 40) return undefined;
  return name.replace(/\b\p{L}/gu, (ch) => ch.toUpperCase());
}

function extractName(turns: ChatTurn[], phone: string): string | undefined {
  const userText = turns.filter((t) => t.role === "user").map((t) => t.content);
  const patterns: RegExp[] = [
    /(?:my name is|name is|name\s*[:\-]|ami|amar naam|amar nam|আমার নাম)\s+([\p{L}][\p{L}\s.'-]{1,40})/iu,
    /(?:i am|i'm|this is)\s+([\p{L}][\p{L}\s.'-]{1,40})/iu,
  ];
  for (const text of [...userText].reverse()) {
    for (const p of patterns) {
      const m = text.match(p);
      if (m) {
        // Cut trailing clauses like "and my number is ..."
        const name = cleanName(m[1].split(/\b(?:and|phone|number|whatsapp|from|for)\b/i)[0]);
        if (name) return name;
      }
    }
    // "Mahir and 01833226462" / "Mahir, 0183..." — name right before phone.
    const norm = normalizeDigits(text);
    const idx = norm.replace(/[\s-]/g, "").indexOf(phone);
    if (idx > 0) {
      const before = norm.slice(0, norm.length - (norm.replace(/[\s-]/g, "").length - idx));
      const name = cleanName(before.split(/[.!?\n]/).pop() || "");
      if (name) return name;
    }
    // A short user message that is just a name (bot asked "your name?").
    if (/^[\p{L}][\p{L}\s.'-]{1,30}$/u.test(text.trim()) && text.trim().split(/\s+/).length <= 3) {
      const name = cleanName(text);
      if (name) return name;
    }
  }
  return undefined;
}

function extractPlan(turns: ChatTurn[], planNames: string[]): string | undefined {
  const candidates = [...planNames, "Starter", "Growth", "Commercial", "Enterprise"];
  // Prefer the customer's own words, most recent first; then assistant's.
  for (const role of ["user", "assistant"] as const) {
    const texts = turns.filter((t) => t.role === role).map((t) => t.content).reverse();
    for (const text of texts) {
      for (const name of candidates) {
        if (new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) {
          return planNames.find((p) => p.toLowerCase() === name.toLowerCase()) || name;
        }
      }
    }
  }
  return undefined;
}

const PROJECT_HINT = /(website|web ?site|store|shop|e-?commerce|landing|game|gaming|sell|selling|business|project|banate|banabo|chai|lagbe|dorkar|ওয়েবসাইট|দোকান|ব্যবসা|গেম)/i;
const CHIP_ONLY = /^(packages? & price|free consultation|payment methods?|how to start|hi|hello|salam|assalamu alaikum|thanks?|thank you|ok|okay|yes|no)[.!]?$/i;

function extractProject(turns: ChatTurn[], phone: string): string | undefined {
  const parts: string[] = [];
  for (const t of turns) {
    if (t.role !== "user") continue;
    let text = normalizeDigits(t.content).trim();
    if (CHIP_ONLY.test(text)) continue;
    // Strip the phone number and "Name and" prefixes from the sentence.
    text = text.replace(/(?:\+?880|0)?[\s-]?1[3-9](?:[\s-]?\d){8}\b/g, "").trim();
    text = text.replace(/^[\p{L}\s.'-]{1,30}?\s+(?:and|,)\s*$/iu, "").trim();
    if (text.length < 8) continue;
    if (PROJECT_HINT.test(text) || text.length >= 25) parts.push(text);
  }
  const project = [...new Set(parts)].join(" ").replace(/\s+/g, " ").trim().slice(0, 600);
  return project || undefined;
}

/** Extract a lead from history + latest message. Null when no BD phone. */
export function extractChatLead(
  history: ChatTurn[],
  message: string,
  planNames: string[] = [],
): ExtractedChatLead | null {
  const turns: ChatTurn[] = [...history, { role: "user", content: message }];
  // Most recent phone mentioned by the customer wins.
  let phone: string | null = null;
  for (const t of [...turns].reverse()) {
    if (t.role !== "user") continue;
    phone = findBdPhone(t.content);
    if (phone) break;
  }
  if (!phone) return null;
  const email = turns
    .filter((t) => t.role === "user")
    .map((t) => t.content.match(/[^@\s]+@[^@\s]+\.[^@\s]+/)?.[0])
    .filter(Boolean)
    .pop();
  return {
    phone,
    name: extractName(turns, phone),
    email: email || undefined,
    plan: extractPlan(turns, planNames),
    project: extractProject(turns, phone),
  };
}
