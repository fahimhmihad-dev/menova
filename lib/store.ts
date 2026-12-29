import { DEFAULT_CONTENT } from "./defaults";
import { getSupabase } from "./supabase";
import type { Lead, SiteContent } from "./types";

/** Content + leads persistence.
 *  With Supabase configured: site_content (key='site', jsonb) + leads table.
 *  Without it: in-memory demo store seeded from defaults (resets on restart),
 *  so the site and admin panel still run locally / before Fahim adds keys. */

let demoContent: SiteContent = structuredClone(DEFAULT_CONTENT);
let demoLeads: Lead[] = [];

/** Business-model guarantee (2026-12-20): Menova has NO monthly subscription
 *  and shows NO package prices. Price is decided after contact, based on the
 *  client's website project. Stored Supabase content may still contain old
 *  subscription wording/prices — sanitize on every read AND save so prices,
 *  trial and monthly claims can never render, whatever is in the database.
 *  Legacy fields (monthlyBdt/usd/trialDays) stay in the data for backward
 *  compatibility but are ignored by all rendering. */
function cleanText(s: string): string {
  // Keep the honest model statement intact ("no monthly subscription" is the
  // truth, not a subscription claim) while removing actual subscription claims.
  const KEEP = "\u0001KEEP_NO_SUB\u0001";
  const KEEP_CAP = "\u0001KEEP_NO_SUB_CAP\u0001";
  const KEEP2 = "\u0001KEEP_PBP\u0001";
  return s
    .replace(/\bNo monthly subscription/g, KEEP_CAP)
    .replace(/no monthly subscription/gi, KEEP)
    .replace(/project-based pricing/gi, KEEP2)
    .replace(/(৳|\$)\s?[\d,]+(\.\d+)?\s*(\/month|per month|monthly)?/gi, "contact for price")
    .replace(/\b\d+\s*-?\s*day\s+free\s+trial\b/gi, "free consultation")
    .replace(/\bfree\s+trial\b/gi, "free consultation")
    .replace(/\bmonthly\s+subscription\b/gi, "project-based pricing")
    .replace(/\bsubscription\b/gi, "project-based pricing")
    .replace(/orders\/month/gi, "orders")
    .replace(/\bpaid\s+plans\b/gi, "packages")
    .replace(/\bpricing\s+plans\b/gi, "packages")
    .replace(/\bplans\b/gi, "packages")
    .replace(/\bplan\b/gi, "package")
    .replace(/\bpricing\b/gi, "packages & price")
    .split(KEEP_CAP).join("No monthly subscription")
    .split(KEEP).join("no monthly subscription")
    .split(KEEP2).join("project-based pricing");
}

export function sanitizeContent(input: SiteContent): SiteContent {
  const c = structuredClone(input);
  if (/start for free/i.test(c.hero.cta)) c.hero.cta = "Get a free quote";
  c.hero.subtitle = cleanText(c.hero.subtitle);
  c.brand.announcement = cleanText(c.brand.announcement || "");
  c.steps = c.steps.map((s) =>
    /trial|sign up free/i.test(s.text)
      ? { title: "Contact us", text: "Tell us about your website project and the package you are interested in." }
      : { title: cleanText(s.title), text: cleanText(s.text) },
  );
  if (/plan|pricing/i.test(c.pricing.heading)) c.pricing.heading = "Packages for every stage";
  if (/start small|scale fast|subscription|monthly|trial/i.test(c.pricing.sub))
    c.pricing.sub = "No monthly subscription. Choose a package, contact us, and we will confirm the price based on your website project.";
  c.pricing.plans = c.pricing.plans.map((p) => ({
    ...p,
    description: cleanText(p.description),
    features: p.features.map(cleanText),
  }));
  c.faqs = c.faqs.map((f) =>
    /free trial|trial/i.test(f.q)
      ? { q: "How does pricing work?", a: "Menova has no monthly subscription. Choose a package and contact us — we discuss your website project first, then confirm the price based on your project requirements and inform you before any work begins." }
      : { q: cleanText(f.q), a: cleanText(f.a) },
  );
  const about = { ...structuredClone(DEFAULT_CONTENT.about!), ...(c.about ?? {}) };
  about.heading = cleanText(about.heading); about.body = cleanText(about.body);
  about.services = (about.services?.length ? about.services : DEFAULT_CONTENT.about!.services).map(cleanText);
  about.values = (about.values?.length ? about.values : DEFAULT_CONTENT.about!.values).map((v) => ({
    ...v, title: cleanText(v.title), text: cleanText(v.text),
  }));
  c.about = about;
  if (c.support) c.support = { greeting: cleanText(c.support.greeting), fallback: cleanText(c.support.fallback) };
  // Old self-serve SaaS copy (stored content) -> project-based model copy.
  if (/create your store|automate your/i.test(`${c.hero.titleLine1} ${c.hero.titleLine2}`)) {
    c.hero.titleLine1 = DEFAULT_CONTENT.hero.titleLine1;
    c.hero.titleLine2 = DEFAULT_CONTENT.hero.titleLine2;
    c.hero.accentWord = DEFAULT_CONTENT.hero.accentWord;
  }
  if (/all-in-one eCommerce platform/i.test(c.hero.subtitle)) c.hero.subtitle = DEFAULT_CONTENT.hero.subtitle;
  c.steps = c.steps.map((st, i) =>
    /set up your store|start selling online|manage every order from one dashboard/i.test(`${st.title} ${st.text}`)
      ? structuredClone(DEFAULT_CONTENT.steps[Math.min(i, DEFAULT_CONTENT.steps.length - 1)])
      : st,
  );
  if (c.stats?.some((st) => /250\+|10L|45%|stores launched|sales processed|less manual/i.test(`${st.value} ${st.label}`)))
    c.stats = structuredClone(DEFAULT_CONTENT.stats);
  c.pricing.plans = c.pricing.plans.map((pl) => {
    const def = DEFAULT_CONTENT.pricing.plans.find((d) => d.id === pl.id || d.name.toLowerCase() === pl.name.toLowerCase());
    const saasLimit = pl.features.some((f) => /^\d[\d,]*\s+(stores?|orders|users|products)$/i.test(f.trim()) || /site builder|theme variants/i.test(f));
    return def && saasLimit ? { ...pl, features: [...def.features] } : pl;
  });
  // Real contact (2026-12-20): replace placeholders wherever stored.
  if (!c.footer.phone || /X{3,}/.test(c.footer.phone)) c.footer.phone = "+8809678932287";
  if (!c.footer.email || c.footer.email.endsWith(".example") || c.footer.email === "contact@menovabuilds.com") c.footer.email = "contact@menovabuilds.xyz";
  return c;
}

export async function getContent(): Promise<{ content: SiteContent; source: "supabase" | "demo" }> {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("site_content").select("value").eq("key", "site").maybeSingle();
    if (!error && data?.value) return { content: sanitizeContent({ ...structuredClone(DEFAULT_CONTENT), ...(data.value as SiteContent) }), source: "supabase" };
    if (!error) return { content: structuredClone(DEFAULT_CONTENT), source: "supabase" };
  }
  return { content: sanitizeContent(demoContent), source: "demo" };
}

export async function saveContent(rawContent: SiteContent): Promise<"supabase" | "demo"> {
  const content = sanitizeContent(rawContent);
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from("site_content").upsert({ key: "site", value: content, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    return "supabase";
  }
  demoContent = structuredClone(content);
  return "demo";
}

export async function resetContent(): Promise<"supabase" | "demo"> {
  return saveContent(structuredClone(DEFAULT_CONTENT));
}

export async function addLead(lead: Omit<Lead, "id" | "created_at">): Promise<void> {
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from("leads").insert(lead);
    if (error) throw new Error(error.message);
    return;
  }
  demoLeads.unshift({ ...lead, id: crypto.randomUUID(), created_at: new Date().toISOString() });
}

/** Save a Support-chatbot lead, deduped by phone within 24h: a repeat
 *  message from the same customer updates the existing lead with any
 *  richer name/plan/project instead of creating duplicates. Returns
 *  "created" | "updated". Throws if the insert/update fails, so callers
 *  must not tell the customer their details were received. */
export async function upsertChatLead(lead: {
  name?: string; email?: string; phone: string; message?: string; plan?: string;
}): Promise<"created" | "updated"> {
  const row = {
    kind: "chatbot" as const,
    name: lead.name || null,
    email: lead.email || null,
    phone: lead.phone,
    message: lead.message || null,
    plan: lead.plan || null,
  };
  const sb = getSupabase();
  if (sb) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: existing } = await sb
      .from("leads").select("id,name,email,message,plan")
      .eq("kind", "chatbot").eq("phone", lead.phone).gte("created_at", since)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (existing?.id) {
      const { error } = await sb.from("leads").update({
        name: row.name || existing.name,
        email: row.email || existing.email,
        // Keep the longest project description seen so far.
        message: (row.message || "").length >= (existing.message || "").length ? row.message : existing.message,
        plan: row.plan || existing.plan,
      }).eq("id", existing.id);
      if (error) throw new Error(error.message);
      return "updated";
    }
    const { error } = await sb.from("leads").insert(row);
    if (error) throw new Error(error.message);
    return "created";
  }
  const since = Date.now() - 24 * 60 * 60 * 1000;
  const existing = demoLeads.find(
    (l) => l.kind === "chatbot" && l.phone === lead.phone && new Date(l.created_at).getTime() >= since,
  );
  if (existing) {
    existing.name = lead.name || existing.name;
    existing.email = lead.email || existing.email;
    if ((lead.message || "").length >= (existing.message || "").length) existing.message = lead.message;
    existing.plan = lead.plan || existing.plan;
    return "updated";
  }
  demoLeads.unshift({
    id: crypto.randomUUID(), kind: "chatbot", name: lead.name, email: lead.email,
    phone: lead.phone, message: lead.message, plan: lead.plan,
    created_at: new Date().toISOString(),
  });
  return "created";
}

export async function listLeads(): Promise<Lead[]> {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("leads").select("*").order("created_at", { ascending: false }).limit(200);
    if (error) throw new Error(error.message);
    return (data ?? []) as Lead[];
  }
  return demoLeads;
}

export async function deleteLead(id: string): Promise<void> {
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from("leads").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return;
  }
  demoLeads = demoLeads.filter((l) => l.id !== id);
}
