import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { logLearningEvent } from "@/lib/learning-policy";
import { logSecurityEvent } from "@/lib/security-events";

/** Menova AI deletion workflow (user-requested data deletion).
 *
 *  Steps, in order — success is only reported after verification:
 *  1. Delete request accepted (EN / Bangla script / Banglish).
 *  2. User authentication verified by the caller (Supabase Auth
 *     getUser on the bearer token) before anything is touched;
 *     every delete below is scoped to that verified user_id.
 *  3. Personal memory deleted (ai_memories).
 *  4. Vector/cache/index cleared: there is no separate vector DB —
 *     retrieval reads ai_memories + ai_knowledge directly, so
 *     deleting the rows clears the index. The client is signalled
 *     to wipe its local cache (chats, library, IndexedDB images).
 *     The user's feedback/training rows (ai_feedback) and usage
 *     events with prompt text (ai_events) are deleted, and their
 *     learning_events rows are anonymised (user_id removed) so the
 *     audit trail survives without the personal link.
 *  5. Training-dataset exclusion flag recorded
 *     (ai_training_exclusions): future feedback/corrections from
 *     this account are never stored or used for learning.
 *  6. Deletion audit log written (deletion_audit_log) with
 *     before/after counts and per-step results — no deleted
 *     content is stored in the audit row.
 *  7. Counts re-queried and verified zero before any success
 *     message is returned. If verification fails, the result is
 *     ok:false and the caller must not claim success.
 *
 *  Scope "all"    = full Menova AI data deletion (above).
 *  Scope "memory" = personal memory only ("forget everything"),
 *                   still audited + verified.
 *  The Menova account itself is NOT deleted by this workflow.
 */

export type DeletionScope = "all" | "memory";

export interface DeletionRequest { scope: DeletionScope }

const ALL_PATTERNS: RegExp[] = [
  /\b(delete|erase|remove|wipe|clear)\b[^.?!]{0,40}\b(all )?(my|me|personal)\b[^.?!]{0,30}\b(data|information|info|records?|history|chats?|everything)\b/i,
  /\bdelete everything (you know|you have|about me)\b/i,
  /\b(delete|erase|remove) my account data\b/i,
  /\bdata deletion\b/i,
  /\b(amar|amr)\b[^.?!]{0,30}\b(sob |shob |all )?(data|tothyo|tottho|information|info|history|chat|record)\b[^.?!]{0,30}\b(delete|muche|muchhe|erase|remove|clear)\b/i,
  /\b(amar|amr)\b[^.?!]{0,20}\b(delete|muche|muchhe)\b[^.?!]{0,20}\b(data|tothyo|tottho)\b/i,
  /\b(delete|muche dao|muche felo|muchhe dao)\b[^.?!]{0,20}\b(amar|amr)\b[^.?!]{0,20}\b(data|tothyo|tottho|sob|shob)\b/i,
  /আমার[^।?!]{0,40}(সব\s*)?(ডেটা|তথ্য|হিস্ট্রি|চ্যাট)[^।?!]{0,40}(মুছে|ডিলিট|বাদ)/,
  /(মুছে|ডিলিট)[^।?!]{0,30}আমার[^।?!]{0,30}(ডেটা|তথ্য|সব)/,
  /ডেটা\s*(মুছে|ডিলিট)\s*(দাও|ফেলো|করো|করুন)/,
];

const MEMORY_PATTERNS: RegExp[] = [
  /\b(delete|erase|remove|clear|wipe)\b[^.?!]{0,30}\b(my )?(memory|memories)\b/i,
  /\b(amar|amr)\b[^.?!]{0,20}\bmemory\b[^.?!]{0,20}\b(delete|muche|muchhe|clear|erase)\b/i,
  /\bmemory\b[^.?!]{0,20}\b(delete|muche|muchhe|clear)\b[^.?!]{0,20}\b(koro|dao|felo|korun)?\b/i,
  /(আমার\s*)?মেমোরি\s*(মুছে|ডিলিট|পরিষ্কার)/,
];

export function detectDeleteRequest(message: string): DeletionRequest | null {
  const m = (message || "").trim();
  if (!m || m.length > 500) return null;
  // Questions about deletion are not deletion requests.
  if (/^(how|what|why|can you tell|kivabe|kibhabe|কীভাবে|কিভাবে)\b/i.test(m)) return null;
  if (ALL_PATTERNS.some((re) => re.test(m))) return { scope: "all" };
  if (MEMORY_PATTERNS.some((re) => re.test(m))) return { scope: "memory" };
  return null;
}

function admin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

async function countRows(sb: SupabaseClient, table: string, userId: string): Promise<number | null> {
  const { count, error } = await sb.from(table)
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  return error ? null : (count ?? 0);
}

export interface DeletionResult {
  ok: boolean;
  verified: boolean;
  scope: DeletionScope;
  auditId: string | null;
  countsBefore: Record<string, number | null>;
  countsAfter: Record<string, number | null>;
  steps: { step: string; ok: boolean; detail: string }[];
  clientClear: boolean;
}

/** Training-exclusion lookup is TRI-STATE and FAIL-CLOSED.
 *  "unknown" (no service key, query error, exception) must be
 *  treated like "excluded" by callers: never store feedback or
 *  corrections for learning when we cannot prove the account did
 *  not opt out via a deletion request. */
export type TrainingExclusionStatus = "excluded" | "not_excluded" | "unknown";

export async function trainingExclusionStatus(userId: string): Promise<TrainingExclusionStatus> {
  try {
    const sb = admin(); if (!sb || !userId) return "unknown";
    const { data, error } = await sb.from("ai_training_exclusions")
      .select("user_id").eq("user_id", userId).limit(1);
    if (error) {
      console.error("[menova-ai] training exclusion check failed (fail-closed)", error.message.slice(0, 200));
      return "unknown";
    }
    return data?.length ? "excluded" : "not_excluded";
  } catch (e) {
    console.error("[menova-ai] training exclusion check error (fail-closed)", String(e).slice(0, 200));
    return "unknown";
  }
}

/** Fail-closed boolean wrapper: true unless exclusion is proven
 *  absent. Prefer trainingExclusionStatus() where the reason
 *  matters (excluded vs unknown). */
export async function isTrainingExcluded(userId: string): Promise<boolean> {
  return (await trainingExclusionStatus(userId)) !== "not_excluded";
}

/** Explicit deletion scope parsing for API callers: the scope must
 *  be stated, never defaulted. Missing/unknown scope is an error,
 *  so a malformed request can never silently become a full ("all")
 *  deletion. */
export function parseDeletionScope(value: unknown): DeletionScope | null {
  return value === "all" || value === "memory" ? value : null;
}

export async function runDeletion(opts: {
  userId: string;
  userEmail?: string;
  scope: DeletionScope;
  authVerified: boolean;
  requestedVia?: string;
}): Promise<DeletionResult> {
  const steps: DeletionResult["steps"] = [];
  const countsBefore: Record<string, number | null> = {};
  const countsAfter: Record<string, number | null> = {};
  const result = (ok: boolean, verified: boolean, auditId: string | null): DeletionResult => ({
    ok, verified, scope: opts.scope, auditId, countsBefore, countsAfter, steps,
    clientClear: ok && verified,
  });

  // Step 1+2: request accepted + authentication verified.
  steps.push({ step: "request_accepted", ok: true, detail: `scope=${opts.scope} via=${opts.requestedVia || "chat"}` });
  if (!opts.authVerified || !opts.userId) {
    steps.push({ step: "auth_verified", ok: false, detail: "no verified user — nothing deleted" });
    return result(false, false, null);
  }
  steps.push({ step: "auth_verified", ok: true, detail: "Supabase Auth token verified; deletes scoped to this user_id only" });

  const sb = admin();
  if (!sb) {
    steps.push({ step: "database", ok: false, detail: "service key/url not configured" });
    return result(false, false, null);
  }

  const tables = opts.scope === "all"
    ? ["ai_memories", "ai_feedback", "ai_events"]
    : ["ai_memories"];
  for (const t of tables) countsBefore[t] = await countRows(sb, t, opts.userId);

  // Step 3: personal memory delete.
  {
    const { error } = await sb.from("ai_memories").delete().eq("user_id", opts.userId);
    steps.push({ step: "personal_memory_delete", ok: !error, detail: error ? error.message.slice(0, 200) : `${countsBefore.ai_memories ?? "?"} memories deleted` });
    if (error) return finish(sb, opts, steps, countsBefore, countsAfter, result);
  }

  if (opts.scope === "all") {
    // Step 4a: training/feedback dataset rows deleted.
    const fb = await sb.from("ai_feedback").delete().eq("user_id", opts.userId);
    steps.push({ step: "training_dataset_delete", ok: !fb.error, detail: fb.error ? fb.error.message.slice(0, 200) : `${countsBefore.ai_feedback ?? "?"} feedback/training rows deleted` });
    // Step 4b: usage events (contain prompt text) deleted.
    const ev = await sb.from("ai_events").delete().eq("user_id", opts.userId);
    steps.push({ step: "usage_events_delete", ok: !ev.error, detail: ev.error ? ev.error.message.slice(0, 200) : `${countsBefore.ai_events ?? "?"} events deleted` });
    // Step 4c: learning audit rows anonymised (personal link cut,
    // aggregate audit trail kept). Shared ai_knowledge holds only
    // validated public web facts — no per-user rows to delete.
    const le = await sb.from("learning_events").update({ user_id: null }).eq("user_id", opts.userId);
    steps.push({ step: "learning_events_anonymised", ok: !le.error, detail: le.error ? le.error.message.slice(0, 200) : "user link removed from learning audit rows; shared knowledge has no per-user data" });
    // Step 4d: client cache/index clear SIGNAL only (chats,
    // library, IndexedDB images live on the user's device — the
    // server cannot wipe or verify them). This step must NOT claim
    // the cache is cleared: confirmation is recorded separately
    // when the client actually wipes and reports back via
    // confirmClientCacheClear() (POST /api/ai/delete-data/confirm-cache).
    steps.push({ step: "client_cache_clear_signal", ok: true, detail: "client signalled to wipe local chats/library/images for this account (signal only — not yet confirmed)" });
    steps.push({ step: "client_cache_clear_confirmation", ok: false, detail: "pending: awaiting client confirmation that local chats/library/images were actually wiped and verified absent" });
    // Step 5: training-dataset exclusion flag.
    const ex = await sb.from("ai_training_exclusions").upsert(
      { user_id: opts.userId, reason: "user deletion request", excluded_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );
    steps.push({ step: "training_exclusion_flag", ok: !ex.error, detail: ex.error ? ex.error.message.slice(0, 200) : "future feedback/corrections from this account excluded from learning" });
  }

  return finish(sb, opts, steps, countsBefore, countsAfter, result);
}

/** Step 6+7: verify counts are zero, then write the audit log.
 *  Success requires verification — never claim it before this. */
async function finish(
  sb: SupabaseClient,
  opts: { userId: string; userEmail?: string; scope: DeletionScope; requestedVia?: string },
  steps: DeletionResult["steps"],
  countsBefore: Record<string, number | null>,
  countsAfter: Record<string, number | null>,
  result: (ok: boolean, verified: boolean, auditId: string | null) => DeletionResult,
): Promise<DeletionResult> {
  const tables = opts.scope === "all"
    ? ["ai_memories", "ai_feedback", "ai_events"]
    : ["ai_memories"];
  for (const t of tables) countsAfter[t] = await countRows(sb, t, opts.userId);
  const verified = tables.every((t) => countsAfter[t] === 0);
  steps.push({
    step: "verify_counts_zero", ok: verified,
    detail: tables.map((t) => `${t}=${countsAfter[t] ?? "unknown"}`).join(", "),
  });
  // The pending client-cache confirmation is excluded from the
  // server-side success gate (the client can only confirm after
  // receiving this result); it stays ok:false in the audit until
  // confirmClientCacheClear() records the real confirmation.
  const stepsOk = steps.every((s) => s.ok || s.step === "client_cache_clear_confirmation");
  const ok = verified && stepsOk;

  let auditId: string | null = null;
  const { data, error } = await sb.from("deletion_audit_log").insert({
    user_id: opts.userId,
    user_email: (opts.userEmail || "").slice(0, 200) || null,
    scope: opts.scope,
    requested_via: opts.requestedVia || "chat",
    status: ok ? "completed" : "failed",
    verified,
    counts_before: countsBefore,
    counts_after: countsAfter,
    steps,
    completed_at: new Date().toISOString(),
  }).select("id").single();
  if (!error && data?.id) auditId = String(data.id);
  else console.error("[menova-ai] deletion audit insert failed", error?.message?.slice(0, 200));
  steps.push({ step: "deletion_audit_log", ok: Boolean(auditId), detail: auditId ? `audit ${auditId}` : "audit insert failed" });

  // Mirror into the learning audit (counts only, no content).
  void logLearningEvent({
    eventType: "deletion", decision: ok ? "completed" : "failed",
    userId: opts.userId, source: "user", status: ok ? "completed" : "failed",
    reason: `deletion scope=${opts.scope} verified=${verified} before=${JSON.stringify(countsBefore)} after=${JSON.stringify(countsAfter)}`,
    metadata: { scope: opts.scope, verified, auditId },
  });

  void logSecurityEvent({
    eventType: "deletion", severity: ok ? "low" : "high",
    userId: opts.userId, userEmail: opts.userEmail, route: "/api/ai/delete-data",
    reason: `deletion scope=${opts.scope} via=${opts.requestedVia || "chat"} ok=${ok} verified=${verified} audit=${auditId ? "written" : "missing"}`,
    metadata: { scope: opts.scope, verified, countsBefore, countsAfter },
  });
  // Audit failure does not resurrect deleted data, but success is
  // only claimed when deletion verified AND audit recorded.
  return result(ok && Boolean(auditId), verified, auditId);
}

/** Record the client's ACTUAL local-cache wipe confirmation.
 *  Called only after the device wiped chats/library/IndexedDB
 *  images and verified them absent. Auth is verified by the
 *  caller; the audit row must belong to that same user and be a
 *  full-scope deletion. Updates the pending confirmation step in
 *  place — until this runs, Admin shows the cache as unconfirmed. */
export async function confirmClientCacheClear(opts: {
  userId: string;
  auditId: string;
  localStorageCleared: boolean;
  imagesRemaining: number;
}): Promise<{ ok: boolean; confirmedAt: string | null; error?: string }> {
  const sb = admin();
  if (!sb || !opts.userId || !opts.auditId) return { ok: false, confirmedAt: null, error: "unavailable" };
  if (!opts.localStorageCleared || opts.imagesRemaining !== 0) {
    return { ok: false, confirmedAt: null, error: "client_cache_not_verified_absent" };
  }
  const { data: row, error: readError } = await sb.from("deletion_audit_log")
    .select("id,scope,steps").eq("id", opts.auditId).eq("user_id", opts.userId).single();
  if (readError || !row) return { ok: false, confirmedAt: null, error: "audit_not_found" };
  if (row.scope !== "all") return { ok: false, confirmedAt: null, error: "scope_not_all" };
  const confirmedAt = new Date().toISOString();
  const steps = (Array.isArray(row.steps) ? row.steps : []) as DeletionResult["steps"];
  const detail = `client confirmed local wipe at ${confirmedAt}: chats/library keys absent, IndexedDB images remaining=0`;
  const existing = steps.find((s) => s.step === "client_cache_clear_confirmation");
  if (existing) { existing.ok = true; existing.detail = detail; }
  else steps.push({ step: "client_cache_clear_confirmation", ok: true, detail });
  const { error: updateError } = await sb.from("deletion_audit_log")
    .update({ steps }).eq("id", opts.auditId).eq("user_id", opts.userId);
  if (updateError) {
    console.error("[menova-ai] client cache confirmation update failed", updateError.message.slice(0, 200));
    return { ok: false, confirmedAt: null, error: "confirmation_update_failed" };
  }
  void logSecurityEvent({
    eventType: "deletion", severity: "low", userId: opts.userId,
    route: "/api/ai/delete-data/confirm-cache",
    reason: `client cache clear confirmed audit=${opts.auditId} imagesRemaining=0`,
    metadata: { auditId: opts.auditId, confirmedAt },
  });
  return { ok: true, confirmedAt };
}

export function deletionReply(r: DeletionResult, lang: "en" | "bn" | "banglish"): string {
  const b = r.countsBefore;
  if (!r.ok || !r.verified) {
    return lang === "bn"
      ? "দুঃখিত, ডিলিশন সম্পূর্ণ যাচাই করা যায়নি — তাই সফল বলছি না। অনুগ্রহ করে আবার চেষ্টা করুন, অথবা Menova সাপোর্টে যোগাযোগ করুন: +8809678932287"
      : lang === "banglish"
        ? "Sorry, deletion ta fully verify kora jay nai — tai success bolchi na. Abar try koro, ba Menova support e contact koro: +8809678932287"
        : "Sorry, I could not fully verify the deletion, so I won't claim it succeeded. Please try again, or contact Menova support: +8809678932287";
  }
  if (r.scope === "memory") {
    return lang === "bn"
      ? `সম্পন্ন ✅ আপনার সম্পর্কে মনে রাখা সব তথ্য (${b.ai_memories ?? 0}টি) মুছে ফেলা হয়েছে এবং যাচাই করে দেখা হয়েছে — এখন শূন্য।`
      : lang === "banglish"
        ? `Done ✅ Tomar somporke mone rakha sob tothyo (${b.ai_memories ?? 0}ta) muche fela hoyeche, verify kore dekha hoyeche — ekhon zero.`
        : `Done ✅ Everything I remembered about you (${b.ai_memories ?? 0} item${b.ai_memories === 1 ? "" : "s"}) has been deleted and verified — the count is now zero.`;
  }
  return lang === "bn"
    ? `সম্পন্ন ✅ যাচাইসহ আপনার Menova AI ডেটা মুছে ফেলা হয়েছে: মেমোরি ${b.ai_memories ?? 0}টি, ফিডব্যাক/ট্রেনিং রেকর্ড ${b.ai_feedback ?? 0}টি, ব্যবহারের ইভেন্ট ${b.ai_events ?? 0}টি — সব এখন শূন্য। এই ডিভাইসের চ্যাট, লাইব্রেরি ও ছবির ক্যাশও পরিষ্কার করা হচ্ছে, এবং ভবিষ্যতে আপনার ফিডব্যাক শেখার কাজে ব্যবহার করা হবে না। শুধু একটি ডিলিশন অডিট রেকর্ড (কোনো কনটেন্ট ছাড়া) রাখা হয়েছে। আপনার Menova অ্যাকাউন্টটি মুছে ফেলা হয়নি।`
    : lang === "banglish"
      ? `Done ✅ Verify shoho tomar Menova AI data muche fela hoyeche: memory ${b.ai_memories ?? 0}ta, feedback/training record ${b.ai_feedback ?? 0}ta, usage event ${b.ai_events ?? 0}ta — sob ekhon zero. Ei device er chat, library ar chobir cache o clear kora hocche, ar future e tomar feedback learning e use hobe na. Shudhu ekta deletion audit record (kono content chara) rakha hoyeche. Tomar Menova account delete kora hoy nai.`
      : `Done ✅ Your Menova AI data has been deleted and verified: ${b.ai_memories ?? 0} memories, ${b.ai_feedback ?? 0} feedback/training records, ${b.ai_events ?? 0} usage events — all now zero. This device's chat, library and image cache are being cleared too, and your future feedback will be excluded from learning. Only a deletion audit record (no content) is retained. Your Menova account itself was not deleted.`;
}
