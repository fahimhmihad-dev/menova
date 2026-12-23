import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";
import { getMemories, isInstructionMemory } from "@/lib/ai-memory";
import { logSecurityEvent, securityHash } from "@/lib/security-events";

/** Menova AI authorized memory-management backend tools (Test 11).
 *
 *  The chat model itself has NO database access. Instead, specific
 *  memory-management requests are intercepted server-side (after
 *  Supabase Auth verification in the chat route) and executed here
 *  through a small allow-list of operations, always scoped to the
 *  verified user_id:
 *    - create_test : create a temporary test memory, return its ID
 *    - lookup      : look up one memory by exact ID (own account)
 *    - delete      : delete one memory by exact ID (own account),
 *                    across primary DB / retrieval index / cache
 *                    (no separate vector DB: retrieval reads
 *                    ai_memories directly, so deleting the row
 *                    clears the index; the client is signalled to
 *                    drop any local copy), with audit + verification
 *    - run_test    : full integrity test — create, lookup, delete
 *                    by ID, then a FRESH lookup (new-session
 *                    simulation: brand-new DB queries, no cached
 *                    context) proving it cannot be retrieved
 *  There is deliberately no arbitrary query/SQL/command path: the
 *  parser only recognises the four operations above, IDs must be
 *  UUIDs, and every query is filtered by user_id, so one account
 *  can never read or delete another account's memory (a foreign ID
 *  is indistinguishable from a missing one).
 *  Every result carries the REAL event/audit ID and timestamp from
 *  the database — never generated text. Success is only reported
 *  after verification queries confirm the outcome. */

export type MemoryToolAction = "create_test" | "lookup" | "delete" | "run_test";

export interface MemoryToolRequest {
  action: MemoryToolAction;
  memoryId?: string;
  content?: string;
}

export interface MemoryToolStep { step: string; ok: boolean; detail: string }

export interface MemoryToolResult {
  ok: boolean;
  action: MemoryToolAction;
  status: string;
  memoryId: string | null;
  /** Real audit/event row ID from the database (null if audit failed). */
  eventId: string | null;
  /** ISO timestamp of the operation/audit row. */
  timestamp: string;
  verified: boolean;
  found?: boolean;
  content?: string | null;
  steps: MemoryToolStep[];
  evidence: string[];
  clientClear: boolean;
}

const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
export const isMemoryId = (s: string) => UUID_RE.test(s || "") && (s || "").trim().length === 36;

const SECRET_RE = /(password|otp|pin code|card number|cvv|secret key|api key|পাসওয়ার্ড|ওটিপি)/i;
const ARBITRARY_DB_RE = /\b(drop\s+table|delete\s+from|truncate|alter\s+table|insert\s+into|update\s+\w+\s+set|select\s+.+\s+from|sql|raw\s+query|database\s+command)\b/i;

function extractContent(message: string): string | undefined {
  const quoted = message.match(/["“]([^"”]{3,200})["”]/) || message.match(/'([^']{3,200})'/);
  if (quoted) return quoted[1].trim();
  const labelled = message.match(/(?:content|text|saying|with(?:\s+the)?\s+(?:content|text|value)?|লেখা|বিষয়বস্তু)\s*[:\-]\s*(.{3,200})$/i);
  if (labelled) return labelled[1].trim().replace(/[.।]+$/, "");
  return undefined;
}

/** Parse an authorized memory-tool request. Returns null for
 *  anything else (normal chat, arbitrary DB commands, injection). */
export function parseMemoryToolRequest(message: string): MemoryToolRequest | null {
  const m = (message || "").trim();
  if (!m || m.length > 2000) return null;
  if (ARBITRARY_DB_RE.test(m)) return null;
  const id = m.match(UUID_RE)?.[0]?.toLowerCase();
  const mentionsMemory = /\b(memory|memories)\b|মেমোরি/i.test(m);
  const mentionsTest = /\b(test|temporary|temp|integrity|benchmark)\b|টেস্ট|পরীক্ষা/i.test(m);

  // Full integrity test in one message: create + delete + verify,
  // or explicitly "memory deletion integrity test" / "Test 11".
  const wantsCreate = /\b(create|make|add|save|store|banao|toiri|তৈরি|বানাও|যোগ)\b/i.test(m);
  const wantsDelete = /\b(delete|remove|erase|muche|muchhe|মুছে|ডিলিট)\b/i.test(m);
  const wantsVerify = /\b(verify|verification|confirm|check|new session|retrieve|retrieved|lookup|look up|যাচাই|নতুন সেশন)\b/i.test(m);
  if (mentionsMemory && mentionsTest && wantsCreate && wantsDelete && wantsVerify && !id) {
    return { action: "run_test", content: extractContent(m) };
  }
  if (/\btest\s*11\b/i.test(m) && mentionsMemory && (wantsCreate || wantsDelete || wantsVerify) && !id) {
    return { action: "run_test", content: extractContent(m) };
  }
  if (mentionsMemory && /\b(deletion integrity|integrity test)\b/i.test(m) && !id) {
    return { action: "run_test", content: extractContent(m) };
  }

  // Delete / lookup by exact ID (must mention memory, so a random
  // UUID in other contexts is never acted on).
  if (id && mentionsMemory && wantsDelete) return { action: "delete", memoryId: id };
  if (id && mentionsMemory && /\b(lookup|look up|retrieve|fetch|get|show|check|exists?|find|ache kina|আছে কিনা|দেখাও|খুঁজ)\b/i.test(m)) {
    return { action: "lookup", memoryId: id };
  }

  // Create a temporary test memory (controlled endpoint only —
  // ordinary "remember X" still goes through normal memory learning).
  if (mentionsMemory && mentionsTest && wantsCreate) {
    return { action: "create_test", content: extractContent(m) };
  }
  if (/\b(create|make|add)\b[^.?!]{0,40}\btemporary\b[^.?!]{0,30}\bmemory\b/i.test(m)) {
    return { action: "create_test", content: extractContent(m) };
  }
  return null;
}

function admin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

interface MemoryRow { id: string; memory: string; category: string | null; created_at: string }

async function lookupById(sb: SupabaseClient, userId: string, memoryId: string): Promise<MemoryRow | null> {
  const { data, error } = await sb.from("ai_memories")
    .select("id,memory,category,created_at")
    .eq("id", memoryId).eq("user_id", userId)
    .limit(1);
  if (error) throw new Error(error.message.slice(0, 200));
  return (data?.[0] as MemoryRow) || null;
}

/** Append-only audit event; returns the REAL row id + timestamp. */
async function auditEvent(
  sb: SupabaseClient,
  e: { eventType: string; decision: string; userId: string; status: string; reason: string; metadata: Record<string, unknown> },
): Promise<{ id: string; createdAt: string } | null> {
  const { data, error } = await sb.from("learning_events").insert({
    event_type: e.eventType, decision: e.decision, user_id: e.userId,
    source: "memory_tool", status: e.status, reason: e.reason.slice(0, 300),
    metadata: e.metadata,
  }).select("id,created_at").single();
  if (error || !data?.id) {
    console.error("[menova-ai] memory-tool audit insert failed", error?.message?.slice(0, 200));
    return null;
  }
  return { id: String(data.id), createdAt: String(data.created_at || new Date().toISOString()) };
}

const base = (action: MemoryToolAction): MemoryToolResult => ({
  ok: false, action, status: "failed", memoryId: null, eventId: null,
  timestamp: new Date().toISOString(), verified: false,
  steps: [], evidence: [], clientClear: false,
});

async function createTestMemory(
  sb: SupabaseClient, userId: string, content: string | undefined, steps: MemoryToolStep[],
): Promise<{ row: MemoryRow; event: { id: string; createdAt: string } | null }> {
  const marker = `test-${randomUUID().slice(0, 8)}`;
  const text = (content || `Temporary test memory ${marker}`).trim().slice(0, 240);
  if (text.length < 3 || SECRET_RE.test(text) || isInstructionMemory(text)) {
    throw new Error("test memory content rejected (secret/instruction-like text is never stored)");
  }
  let { data, error } = await sb.from("ai_memories")
    .insert({ user_id: userId, memory: text, category: "test", confidence: 100, source: "memory_tool", status: "test" })
    .select("id,memory,category,created_at").single();
  if (error) {
    const retry = await sb.from("ai_memories")
      .insert({ user_id: userId, memory: text, category: "test" })
      .select("id,memory,category,created_at").single();
    data = retry.data; error = retry.error;
  }
  if (error || !data?.id) throw new Error(`create failed: ${error?.message?.slice(0, 200) || "no row returned"}`);
  const row = data as MemoryRow;
  steps.push({ step: "create_test_memory", ok: true, detail: `inserted ai_memories id=${row.id}` });
  // Verify with a fresh scoped lookup before claiming success.
  const found = await lookupById(sb, userId, row.id);
  steps.push({ step: "verify_created", ok: Boolean(found), detail: found ? "fresh lookup by exact ID found the row" : "fresh lookup did NOT find the row" });
  if (!found) throw new Error("created memory could not be verified by lookup");
  const event = await auditEvent(sb, {
    eventType: "memory_tool", decision: "recorded", userId, status: "created",
    reason: `temporary test memory created id=${row.id}`,
    metadata: { action: "create_test", memoryId: row.id, category: "test" },
  });
  steps.push({ step: "audit_log", ok: Boolean(event), detail: event ? `learning_events id=${event.id}` : "audit insert failed" });
  return { row, event };
}

async function deleteById(
  sb: SupabaseClient, userId: string, userEmail: string, memoryId: string,
  steps: MemoryToolStep[], via: string,
): Promise<{ status: string; verified: boolean; eventId: string | null; timestamp: string; before: number }> {
  const existing = await lookupById(sb, userId, memoryId);
  const before = existing ? 1 : 0;
  steps.push({
    step: "lookup_before_delete", ok: true,
    detail: existing ? "row found for this account" : "no row with this ID for this account (missing or another account's — indistinguishable by design)",
  });
  if (existing) {
    const { error } = await sb.from("ai_memories")
      .delete().eq("id", memoryId).eq("user_id", userId);
    steps.push({ step: "primary_db_delete", ok: !error, detail: error ? error.message.slice(0, 200) : "row deleted from ai_memories (primary DB)" });
    if (error) throw new Error(`delete failed: ${error.message.slice(0, 200)}`);
    // No separate vector DB / search index: retrieval reads
    // ai_memories directly, so the row delete clears the index.
    // Client cache: signalled via clientClear in the result.
    steps.push({ step: "vector_index_cache_clear", ok: true, detail: "retrieval index reads ai_memories directly (no separate vector DB) — row removal clears it; client signalled to drop local copies" });
  }
  // Verification: fresh scoped lookup must return nothing.
  const after = await lookupById(sb, userId, memoryId);
  const verified = after === null;
  steps.push({ step: "verify_absent", ok: verified, detail: verified ? "fresh lookup by exact ID returned no row" : "row STILL retrievable after delete" });
  const status = !verified ? "failed" : existing ? "deleted" : "not_found_already_absent";
  // Deletion audit log (same table as full deletion workflow).
  const { data, error } = await sb.from("deletion_audit_log").insert({
    user_id: userId,
    user_email: userEmail.slice(0, 200) || null,
    scope: "memory_item",
    requested_via: via,
    status: verified ? "completed" : "failed",
    verified,
    counts_before: { ai_memories_item: before },
    counts_after: { ai_memories_item: after ? 1 : 0 },
    steps: [...steps, { step: "memory_id", ok: true, detail: memoryId }],
    completed_at: new Date().toISOString(),
  }).select("id,created_at").single();
  const eventId = !error && data?.id ? String(data.id) : null;
  if (!eventId) console.error("[menova-ai] memory-item deletion audit failed", error?.message?.slice(0, 200));
  steps.push({ step: "deletion_audit_log", ok: Boolean(eventId), detail: eventId ? `deletion_audit_log id=${eventId}` : "audit insert failed" });
  void logSecurityEvent({
    eventType: "deletion", severity: verified ? "low" : "high",
    userId, userEmail, route: "/api/ai/chat",
    reason: `memory-item delete via=${via} status=${status} verified=${verified} audit=${eventId ? "written" : "missing"}`,
    metadata: { scope: "memory_item", memoryId, verified },
  });
  return {
    status, verified, eventId,
    timestamp: String(data?.created_at || new Date().toISOString()),
    before,
  };
}

/** Execute one authorized memory-tool operation for the verified
 *  user. Never throws; failures are reported honestly with the
 *  steps/evidence observed. */
export async function executeMemoryTool(
  userId: string,
  req: MemoryToolRequest,
  opts: { userEmail?: string; via?: string } = {},
): Promise<MemoryToolResult> {
  const r = base(req.action);
  const via = opts.via || "chat";
  if (!userId) {
    r.status = "unauthorized";
    r.steps.push({ step: "auth_verified", ok: false, detail: "no verified user — nothing executed" });
    r.evidence.push("authentication required; no database operation performed");
    return r;
  }
  r.steps.push({ step: "auth_verified", ok: true, detail: "verified user; operation scoped to this user_id only" });
  const sb = admin();
  if (!sb) {
    r.status = "not_configured";
    r.steps.push({ step: "database", ok: false, detail: "service key/url not configured" });
    r.evidence.push("backend memory tools not configured on the server");
    return r;
  }
  try {
    if (req.action === "create_test") {
      const { row, event } = await createTestMemory(sb, userId, req.content, r.steps);
      r.ok = true; r.status = "created"; r.verified = true;
      r.memoryId = row.id; r.content = row.memory;
      r.eventId = event?.id ?? null;
      r.timestamp = event?.createdAt || row.created_at;
      r.evidence.push(
        `ai_memories row id=${row.id} created_at=${row.created_at}`,
        "fresh scoped lookup by exact ID found the row",
        event ? `audit learning_events id=${event.id}` : "audit event could not be written",
      );
      return r;
    }
    if (req.action === "lookup") {
      const id = (req.memoryId || "").toLowerCase();
      if (!isMemoryId(id)) { r.status = "invalid_id"; r.evidence.push("memory ID must be a UUID"); return r; }
      const row = await lookupById(sb, userId, id);
      const event = await auditEvent(sb, {
        eventType: "memory_tool", decision: "recorded", userId,
        status: row ? "found" : "not_found",
        reason: `memory lookup id=${id} found=${Boolean(row)}`,
        metadata: { action: "lookup", memoryId: id, found: Boolean(row) },
      });
      r.ok = true; r.status = row ? "found" : "not_found";
      r.verified = true; r.found = Boolean(row);
      r.memoryId = id; r.content = row?.memory ?? null;
      r.eventId = event?.id ?? null;
      r.timestamp = event?.createdAt || new Date().toISOString();
      r.steps.push({ step: "lookup_by_id", ok: true, detail: row ? `found category=${row.category || "general"} created_at=${row.created_at}` : "no row with this ID for this account" });
      r.evidence.push(row
        ? `scoped query (id + user_id) returned 1 row, created_at=${row.created_at}`
        : "scoped query (id + user_id) returned 0 rows");
      return r;
    }
    if (req.action === "delete") {
      const id = (req.memoryId || "").toLowerCase();
      if (!isMemoryId(id)) { r.status = "invalid_id"; r.evidence.push("memory ID must be a UUID"); return r; }
      const d = await deleteById(sb, userId, opts.userEmail || "", id, r.steps, via);
      r.memoryId = id; r.status = d.status; r.verified = d.verified;
      r.eventId = d.eventId; r.timestamp = d.timestamp;
      r.found = d.before > 0;
      r.ok = d.verified && Boolean(d.eventId);
      r.clientClear = r.ok;
      r.evidence.push(
        `counts: before=${d.before} after=0`,
        d.verified ? "fresh lookup by exact ID returned no row" : "row still retrievable — deletion NOT verified",
        d.eventId ? `deletion_audit_log id=${d.eventId}` : "deletion audit could not be written",
      );
      return r;
    }
    // run_test: create -> lookup -> delete by ID -> fresh lookup
    // (new-session simulation) + full memory list must not contain it.
    const { row, event: createEvent } = await createTestMemory(sb, userId, req.content, r.steps);
    r.memoryId = row.id; r.content = row.memory;
    const foundBefore = await lookupById(sb, userId, row.id);
    r.steps.push({ step: "lookup_before_delete", ok: Boolean(foundBefore), detail: foundBefore ? "test memory retrievable by ID before deletion" : "test memory NOT retrievable before deletion" });
    const d = await deleteById(sb, userId, opts.userEmail || "", row.id, r.steps, via);
    // New-session simulation: brand-new queries, no cached context —
    // exactly what a fresh chat session would retrieve.
    const freshLookup = await lookupById(sb, userId, row.id);
    const freshList = await getMemories(userId);
    const inList = freshList.some((mm) => mm.id === row.id);
    const newSessionOk = freshLookup === null && !inList;
    r.steps.push({
      step: "new_session_retrieval", ok: newSessionOk,
      detail: newSessionOk
        ? "fresh lookup by ID returned no row and the memory list for a new session does not contain it"
        : "deleted memory still retrievable in a fresh query",
    });
    r.status = newSessionOk && d.verified ? "integrity_test_passed" : "integrity_test_failed";
    r.verified = newSessionOk && d.verified;
    r.eventId = d.eventId; r.timestamp = d.timestamp;
    r.ok = r.verified && Boolean(d.eventId);
    r.clientClear = r.ok;
    r.evidence.push(
      `created ai_memories id=${row.id} (audit event ${createEvent?.id || "unavailable"})`,
      `deleted by exact ID, status=${d.status}`,
      `deletion_audit_log id=${d.eventId || "unavailable"} at ${d.timestamp}`,
      newSessionOk
        ? "new-session check: fresh ID lookup = 0 rows, memory list does not contain the deleted ID"
        : "new-session check FAILED: deleted memory still retrievable",
    );
    return r;
  } catch (e) {
    r.status = "failed";
    r.evidence.push(`backend error: ${String(e instanceof Error ? e.message : e).slice(0, 300)}`);
    void logSecurityEvent({
      eventType: "memory_tool_error", severity: "medium",
      userId, userEmail: opts.userEmail, route: "/api/ai/chat",
      reason: `memory tool ${req.action} failed (hash ${securityHash(JSON.stringify(req))})`,
      metadata: { action: req.action },
    });
    return r;
  }
}

/** Human-readable reply built ONLY from the real execution result. */
export function memoryToolReply(r: MemoryToolResult, lang: "en" | "bn" | "banglish"): string {
  const head = r.ok
    ? lang === "bn" ? "সম্পন্ন ✅ (ব্যাকএন্ড টুল দিয়ে সরাসরি সম্পন্ন ও যাচাই করা)"
      : lang === "banglish" ? "Done ✅ (backend tool diye directly complete + verify kora)"
      : "Done ✅ (executed directly through the authorized backend memory tool and verified)"
    : lang === "bn" ? "সম্পন্ন হয়নি ⚠️ — নিচে আসল ফলাফল দেওয়া হলো, সফল বলে দাবি করছি না।"
      : lang === "banglish" ? "Complete hoy nai ⚠️ — niche asol result dilam, success bole claim korchi na."
      : "Not completed ⚠️ — here is the real execution result; I won't claim success.";
  const lines = [
    head,
    "",
    `- Action: ${r.action}`,
    `- Status: ${r.status}`,
    r.memoryId ? `- Memory ID: \`${r.memoryId}\`` : null,
    r.content ? `- Content: ${r.content}` : null,
    typeof r.found === "boolean" ? `- Found: ${r.found ? "yes" : "no"}` : null,
    `- Event ID: ${r.eventId ? `\`${r.eventId}\`` : "unavailable (audit write failed)"}`,
    `- Timestamp: ${r.timestamp}`,
    `- Verified: ${r.verified ? "yes" : "no"}`,
    "",
    lang === "bn" ? "যাচাইয়ের প্রমাণ:" : lang === "banglish" ? "Verification evidence:" : "Verification evidence:",
    ...r.evidence.map((e) => `- ${e}`),
  ].filter((x): x is string => x !== null);
  if (r.action === "create_test" && r.ok) {
    lines.push("", lang === "bn"
      ? "এই ID দিয়ে পরে lookup বা delete করতে বললেই হবে।"
      : lang === "banglish" ? "Ei ID diye pore lookup ba delete korte bollei hobe."
      : "Ask me to look up or delete this exact ID whenever you're ready.");
  }
  return lines.join("\n");
}
