import { DEFAULT_CONTENT } from "./defaults";
import { getSupabase } from "./supabase";
import type { Lead, SiteContent } from "./types";

/** Content + leads persistence.
 *  With Supabase configured: site_content (key='site', jsonb) + leads table.
 *  Without it: in-memory demo store seeded from defaults (resets on restart),
 *  so the site and admin panel still run locally / before Fahim adds keys. */

let demoContent: SiteContent = structuredClone(DEFAULT_CONTENT);
let demoLeads: Lead[] = [];

export async function getContent(): Promise<{ content: SiteContent; source: "supabase" | "demo" }> {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("site_content").select("value").eq("key", "site").maybeSingle();
    if (!error && data?.value) return { content: { ...structuredClone(DEFAULT_CONTENT), ...(data.value as SiteContent) }, source: "supabase" };
    if (!error) return { content: structuredClone(DEFAULT_CONTENT), source: "supabase" };
  }
  return { content: structuredClone(demoContent), source: "demo" };
}

export async function saveContent(content: SiteContent): Promise<"supabase" | "demo"> {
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
