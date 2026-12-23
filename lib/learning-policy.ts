import { createClient } from "@supabase/supabase-js";

/** Menova AI self-learning control policy.
 *
 * Hybrid learning model (no model-weight training, ever):
 *  - SHARED verified knowledge: public internet facts that clear the
 *    confidence gate below; reused for every user.
 *  - PRIVATE per-user memory: ai_memories, scoped by user_id, never
 *    promoted into shared knowledge.
 *  - QUARANTINE: plausible facts below auto-approve confidence are
 *    stored for corroboration/review but never injected as fact.
 *  - REJECTED: low-confidence / private / poisoned / untrusted input
 *    is not stored as knowledge at all (only an audit event).
 *
 * Confidence gate (roadmap):
 *  >= 90      auto-approve  -> status "verified"    (shared, injected)
 *  65 .. 89   quarantine    -> status "quarantined" (stored, not injected)
 *  < 65       reject        -> status "rejected"    (not stored)
 */

export const AUTO_APPROVE_CONFIDENCE = 90;
export const QUARANTINE_CONFIDENCE = 65;

export type LearningDecision = "auto_approved" | "quarantined" | "rejected";
export type LearningStatus = "verified" | "quarantined" | "unverified" | "conflicted" | "rejected";

export function decisionForConfidence(confidence: number): LearningDecision {
  if (confidence >= AUTO_APPROVE_CONFIDENCE) return "auto_approved";
  if (confidence >= QUARANTINE_CONFIDENCE) return "quarantined";
  return "rejected";
}
export function statusForConfidence(confidence: number): LearningStatus {
  const d = decisionForConfidence(confidence);
  return d === "auto_approved" ? "verified" : d === "quarantined" ? "quarantined" : "rejected";
}
/** Only auto-approved facts may be injected into answers. Legacy rows
 *  with no confidence recorded are treated as quarantined, not fact. */
export function isInjectableKnowledge(row: { status?: string | null; confidence?: number | null }): boolean {
  return (!row.status || row.status === "verified")
    && typeof row.confidence === "number"
    && row.confidence >= AUTO_APPROVE_CONFIDENCE;
}

/** --- Source registry: every source Menova AI may learn from, with
 *  an explicit credibility score. Anything not registered scores 0
 *  and is rejected by the gate. Credibility is the STARTING
 *  confidence; independent corroboration raises it (+4/source, cap
 *  98) and negative feedback lowers it, so a quarantined source can
 *  earn auto-approval only with corroboration. --- */
export interface SourceRegistryEntry {
  name: string;
  kind: "live_api" | "wire" | "broadcaster" | "encyclopedia" | "national_news" | "structured" | "user_feedback";
  credibility: number;
  tier: "auto_approve" | "quarantine" | "reject";
  domains: string[];
  note: string;
}
const entry = (
  name: string, kind: SourceRegistryEntry["kind"], credibility: number,
  domains: string[], note: string,
): SourceRegistryEntry => ({
  name, kind, credibility, domains, note,
  tier: credibility >= AUTO_APPROVE_CONFIDENCE ? "auto_approve"
    : credibility >= QUARANTINE_CONFIDENCE ? "quarantine" : "reject",
});

export const SOURCE_REGISTRY: SourceRegistryEntry[] = [
  entry("CoinGecko", "live_api", 95, ["coingecko.com"], "Structured live crypto prices"),
  entry("ExchangeRate-API", "live_api", 95, ["exchangerate-api.com"], "Structured live FX rates"),
  entry("Gold-API", "live_api", 92, ["gold-api.com"], "Structured live gold price"),
  entry("Reuters", "wire", 92, ["reuters.com"], "International wire service"),
  entry("BBC", "broadcaster", 90, ["bbc.com", "bbc.co.uk"], "Public broadcaster"),
  entry("Live data", "structured", 90, [], "Structured live fact assembled server-side"),
  entry("Britannica", "encyclopedia", 88, ["britannica.com"], "Edited encyclopedia; corroborate to auto-approve"),
  entry("Wikipedia", "encyclopedia", 82, ["wikipedia.org"], "Open encyclopedia; corroborate to auto-approve"),
  entry("Prothom Alo", "national_news", 80, ["prothomalo.com"], "Bangladesh national daily"),
  entry("The Daily Star", "national_news", 80, ["thedailystar.net"], "Bangladesh English daily"),
  entry("bdnews24", "national_news", 78, ["bdnews24.com"], "Bangladesh news agency"),
  entry("User feedback (unverified)", "user_feedback", 30, [], "User correction: feedback only, never auto-approved"),
];

export function sourceRegistryEntry(source: string): SourceRegistryEntry | null {
  return SOURCE_REGISTRY.find((s) => s.name === source) ?? null;
}
export function sourceConfidence(source: string): number {
  return sourceRegistryEntry(source)?.credibility ?? 0;
}
export const SOURCE_CONFIDENCE: Record<string, number> = Object.fromEntries(
  SOURCE_REGISTRY.map((s) => [s.name, s.credibility]),
);
export const TRUSTED_SOURCES = new Set(
  SOURCE_REGISTRY.filter((s) => s.credibility >= QUARANTINE_CONFIDENCE).map((s) => s.name),
);

/** --- learning_events: append-only audit log of every learning
 *  decision (approve / quarantine / reject / corroborate / conflict /
 *  feedback / private-memory save). Admin-visible only (RLS locked,
 *  service-role). Never stores private or poisoned fact text: callers
 *  pass a hash + reason for rejected input instead of the text. --- */
export interface LearningEventInput {
  eventType: string;            // e.g. knowledge_candidate, corroboration, conflict, feedback, private_memory
  decision: LearningDecision | "recorded" | "conflicted" | "promoted" | "demoted" | "completed" | "failed";
  topicKey?: string | null;
  topic?: string | null;
  source?: string | null;
  sourceUrl?: string | null;
  confidence?: number | null;
  status?: string | null;
  reason?: string | null;
  factHash?: string | null;
  knowledgeId?: string | null;
  userId?: string | null;       // only for private-memory / feedback events
  metadata?: Record<string, unknown> | null;
}

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

const clip = (v: string | null | undefined, n: number) => (v ? v.replace(/\s+/g, " ").trim().slice(0, n) : null);

/** Best-effort audit write; a missing table (pre-migration) or any
 *  error must never break chat or learning itself. */
export async function logLearningEvents(events: LearningEventInput[]): Promise<number> {
  try {
    if (!events.length) return 0;
    const sb = admin(); if (!sb) return 0;
    const rows = events.slice(0, 50).map((e) => ({
      event_type: clip(e.eventType, 60) || "knowledge_candidate",
      decision: e.decision,
      topic_key: clip(e.topicKey, 160),
      topic: clip(e.topic, 200),
      source: clip(e.source, 80),
      source_url: clip(e.sourceUrl, 500),
      confidence: typeof e.confidence === "number" ? Math.max(0, Math.min(100, Math.round(e.confidence))) : null,
      status: clip(e.status, 30),
      reason: clip(e.reason, 300),
      fact_hash: clip(e.factHash, 32),
      knowledge_id: e.knowledgeId || null,
      user_id: e.userId || null,
      metadata: e.metadata ?? null,
    }));
    const { data, error } = await sb.from("learning_events").insert(rows).select("id");
    if (error) { console.error("[menova-ai] learning_events insert failed", error.message); return 0; }
    return data?.length ?? 0;
  } catch (e) { console.error("[menova-ai] learning_events error", String(e).slice(0, 200)); return 0; }
}
export const logLearningEvent = (e: LearningEventInput) => logLearningEvents([e]);
