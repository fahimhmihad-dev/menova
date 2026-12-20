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
  const KEEP2 = "\u0001KEEP_PBP\u0001";
  return s
    .replace(/\bNo monthly subscription/g, "No monthly subscription".replace("No", "\u0001CAP\u0001"))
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
    .split(KEEP).join("no monthly subscription")
    .split(KEEP2).join("project-based pricing")
    .split("\u0001CAP\u0001").join("No");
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
