import { createClient } from "@supabase/supabase-js";
import { reformulateQuery, type WebResult } from "@/lib/web-grounding";

/** Menova AI global self-learning (internet knowledge).
 *  When live web grounding runs, verified public facts (structured
 *  live facts + trusted-source snippets) are saved to
 *  public.ai_knowledge with source + learned date and reused in
 *  future answers until they go stale, then refreshed by a new
 *  search. This is GLOBAL knowledge: no private user data is ever
 *  stored here — personal facts stay in per-user ai_memories.
 *  RLS locked, service-role only. All operations best-effort. */

export interface KnowledgeRow {
  id: string;
  topic_key: string;
  topic: string;
  fact: string;
  source: string;
  source_url: string | null;
  learned_at: string;
  expires_at: string;
  hit_count: number;
}

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

const STOP = new Set([
  "the", "a", "an", "is", "are", "was", "were", "what", "who", "when", "where", "why", "how",
  "of", "in", "on", "at", "to", "for", "and", "or", "ke", "ki", "koto", "ekhon", "ajke",
  "current", "currently", "today", "now", "latest", "please", "bolo", "bolun", "janaw",
  "আজকে", "এখন", "কী", "কে", "কত", "বলো",
]);

export function knowledgeKeywords(message: string): string[] {
  const q = reformulateQuery(message).toLowerCase();
  const words = q.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
  return [...new Set(words)].slice(0, 8);
}

export function topicKey(message: string): string {
  return knowledgeKeywords(message).sort().join("-").slice(0, 160) || "general";
}

/** How long a learned fact stays fresh before re-searching. */
export function knowledgeTtlMs(message: string): number {
  const m = message.toLowerCase();
  if (/\b(bitcoin|btc|ethereum|eth|crypto|gold|sona|dollar|exchange rate|usd|bdt|price|dam)\b|সোনা|ডলার|দাম/.test(m))
    return 30 * 60 * 1000; // volatile prices: 30 minutes
  if (/\b(news|headline|score|match|won|winner|weather|temperature)\b|খবর|আবহাওয়া/.test(m))
    return 6 * 60 * 60 * 1000; // news/scores: 6 hours
  if (/\b(prime minister|president|minister|government|election|parliament|pm)\b|প্রধানমন্ত্রী|রাষ্ট্রপতি|সরকার|নির্বাচন/.test(m))
    return 7 * 24 * 60 * 60 * 1000; // office holders: 7 days
  return 3 * 24 * 60 * 60 * 1000; // other current facts: 3 days
}

const PRIVATE_RE = /(\bmy name\b|\bamar nam\b|আমার নাম|\bmy (email|phone|address|password)\b|amar (email|phone|thikana)|password|otp|card number|cvv|api key|secret)/i;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.]+/;
const PHONE_RE = /(?:\+?880|0)1[3-9]\d{8}\b/;

/** Global knowledge must never contain private user data. */
export function isPrivateText(text: string): boolean {
  return PRIVATE_RE.test(text) || EMAIL_RE.test(text) || PHONE_RE.test(text);
}

const TRUSTED = new Set([
  "Wikipedia", "Britannica", "BBC", "Reuters", "Prothom Alo",
  "The Daily Star", "bdnews24", "CoinGecko", "ExchangeRate-API", "Gold-API",
]);

export interface LearnableFact { fact: string; source: string; sourceUrl: string | null }

/** Only verified facts are learned: structured live facts (exact
 *  API figures) and snippets from trusted sources. Random web
 *  snippets are used for the immediate answer but never stored. */
export function learnableFacts(results: WebResult[], facts: string[]): LearnableFact[] {
  const out: LearnableFact[] = [];
  for (const f of facts) {
    const src = f.match(/\(source:\s*([^,)]+)/i)?.[1]?.trim() || "Live data";
    const clean = f.replace(/\s*\(source:[^)]*\)\.?/i, "").trim();
    if (clean.length > 15 && !isPrivateText(clean)) out.push({ fact: clean.slice(0, 600), source: src, sourceUrl: null });
  }
  for (const r of results) {
    if (!TRUSTED.has(r.source)) continue;
    const fact = `${r.title}: ${r.snippet}`.replace(/\s+/g, " ").trim();
    if (fact.length > 30 && !isPrivateText(fact))
      out.push({ fact: fact.slice(0, 600), source: r.source, sourceUrl: r.url || null });
    if (out.length >= 3) break;
  }
  return out.slice(0, 3);
}

export async function saveKnowledge(message: string, results: WebResult[], facts: string[]): Promise<number> {
  try {
    if (isPrivateText(message)) return 0;
    const items = learnableFacts(results, facts);
    if (!items.length) return 0;
    const sb = admin(); if (!sb) return 0;
    const now = new Date();
    const expires = new Date(now.getTime() + knowledgeTtlMs(message));
    const key = topicKey(message);
    const topic = reformulateQuery(message).slice(0, 200);
    const { data, error } = await sb.from("ai_knowledge").upsert(
      items.map((i) => ({
        topic_key: key, topic, fact: i.fact, source: i.source,
        source_url: i.sourceUrl, learned_at: now.toISOString(),
        expires_at: expires.toISOString(), updated_at: now.toISOString(),
      })),
      { onConflict: "topic_key,source" },
    ).select("id");
    if (error) { console.error("[menova-ai] knowledge save failed", error.message); return 0; }
    return data?.length ?? 0;
  } catch (e) { console.error("[menova-ai] knowledge save error", String(e).slice(0, 200)); return 0; }
}

/** Find learned facts relevant to this message (exact topic first,
 *  then keyword overlap). Returns fresh and stale separately so the
 *  caller can reuse fresh, refresh stale, and only fall back to
 *  stale (with its date) when a new search returns nothing. */
export async function lookupKnowledge(message: string): Promise<{ fresh: KnowledgeRow[]; stale: KnowledgeRow[] }> {
  try {
    if (isPrivateText(message)) return { fresh: [], stale: [] };
    const sb = admin(); if (!sb) return { fresh: [], stale: [] };
    const key = topicKey(message);
    const keywords = knowledgeKeywords(message);
    if (!keywords.length) return { fresh: [], stale: [] };
    const { data } = await sb.from("ai_knowledge")
      .select("id,topic_key,topic,fact,source,source_url,learned_at,expires_at,hit_count")
      .order("learned_at", { ascending: false })
      .limit(300);
    const rows = (data as KnowledgeRow[]) || [];
    const scored = rows.map((r) => {
      if (r.topic_key === key) return { r, score: 100 };
      const hay = `${r.topic} ${r.fact}`.toLowerCase();
      const hits = keywords.filter((k) => hay.includes(k)).length;
      // Require most keywords to match so unrelated facts never leak in.
      const score = keywords.length && hits / keywords.length >= 0.6 ? hits : 0;
      return { r, score };
    }).filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map((s) => s.r);
    const now = Date.now();
    const fresh = scored.filter((r) => new Date(r.expires_at).getTime() > now);
    const stale = scored.filter((r) => new Date(r.expires_at).getTime() <= now);
    if (fresh.length) {
      // Count reuse (best-effort, never blocks the answer).
      void sb.from("ai_knowledge")
        .update({ hit_count: (fresh[0].hit_count || 0) + 1 })
        .eq("id", fresh[0].id)
        .then(() => undefined, () => undefined);
    }
    return { fresh, stale };
  } catch { return { fresh: [], stale: [] }; }
}

export function knowledgePromptBlock(rows: KnowledgeRow[], stale = false): string {
  if (!rows.length) return "";
  const lines = rows.map((r) => {
    const learned = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric",
    }).format(new Date(r.learned_at));
    return `- ${r.fact} (source: ${r.source}, learned ${learned})`;
  }).join("\n");
  return stale
    ? `\n\nPreviously learned facts (may be outdated — a fresh lookup returned nothing, so present these with their date and note they may have changed; never present them as guaranteed current):\n${lines}`
    : `\n\nFacts you previously learned from the internet and verified (use them to answer directly and confidently, like your own knowledge; mention the source name only naturally and briefly if useful, never URLs, never say "my database/knowledge table"):\n${lines}`;
}
