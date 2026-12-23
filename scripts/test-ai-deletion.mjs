import { register } from "node:module";
register("./ts-resolver.mjs", import.meta.url);
const { detectDeleteRequest } = await import("../lib/ai-deletion.ts");

let fail = 0;
const is = (msg, scope) => {
  const got = detectDeleteRequest(msg);
  if ((got?.scope || null) !== scope) { console.log("FAIL", JSON.stringify(msg), "expected", scope, "got", got); fail++; }
};

// Full deletion — English
is("delete my data", "all");
is("Delete all my data please", "all");
is("erase my personal data", "all");
is("remove all my information", "all");
is("delete everything you know about me", "all");
is("clear my chat history", "all");
// Full deletion — Banglish
is("amar data delete koro", "all");
is("amar sob data muche dao", "all");
is("amar tothyo muche felo", "all");
is("delete kore dao amar data", "all");
// Full deletion — Bangla script
is("আমার ডেটা মুছে দাও", "all");
is("আমার সব তথ্য মুছে ফেলো", "all");
is("ডেটা ডিলিট করো", "all");
// Memory only
is("delete my memory", "memory");
is("amar memory delete koro", "memory");
is("memory muche dao", "memory");
is("আমার মেমোরি মুছে দাও", "memory");
// Not deletion requests
is("how do I delete my data?", null);
is("kivabe data delete korbo", null);
is("amar nam ki", null);
is("make a video of a cat", null);
is("delete this image background", null);
is("what is the temperature now", null);

// --- Audit fixes ---
const { parseDeletionScope, trainingExclusionStatus, isTrainingExcluded, confirmClientCacheClear } =
  await import("../lib/ai-deletion.ts");

// Deletion scope must be explicit — never default to "all".
for (const [input, expected] of [["all", "all"], ["memory", "memory"], [undefined, null], [null, null], ["", null], ["everything", null], ["ALL", null], [42, null]]) {
  const got = parseDeletionScope(input);
  if (got !== expected) { console.log("FAIL parseDeletionScope", JSON.stringify(input), "expected", expected, "got", got); fail++; }
}

// Training exclusion is tri-state and fail-closed: with no service
// key configured the status is "unknown" and the boolean wrapper
// must say excluded (block learning), never fail open.
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
if ((await trainingExclusionStatus("user-1")) !== "unknown") { console.log("FAIL exclusion status should be unknown without config"); fail++; }
if ((await isTrainingExcluded("user-1")) !== true) { console.log("FAIL isTrainingExcluded must fail closed on unknown"); fail++; }
if ((await trainingExclusionStatus("")) !== "unknown") { console.log("FAIL exclusion status for empty user should be unknown"); fail++; }

// Client cache confirmation must reject unverified wipes.
const badConfirm = await confirmClientCacheClear({ userId: "user-1", auditId: "audit-1", localStorageCleared: false, imagesRemaining: 3 });
if (badConfirm.ok) { console.log("FAIL cache confirmation accepted an unverified wipe"); fail++; }
const noDbConfirm = await confirmClientCacheClear({ userId: "user-1", auditId: "audit-1", localStorageCleared: true, imagesRemaining: 0 });
if (noDbConfirm.ok) { console.log("FAIL cache confirmation claimed success without a database"); fail++; }

// Feedback insert/storage failures must not report success.
const { recordFeedback } = await import("../lib/ai-knowledge.ts");
const fb = await recordFeedback({ userId: "user-1", rating: 1, prompt: "hi", reply: "hello" });
if (fb.ok || !["unavailable", "exclusion_unknown", "insert_failed"].includes(fb.reason)) {
  console.log("FAIL recordFeedback without config should fail closed, got", fb); fail++;
}

console.log(fail ? `${fail} FAILURES (audit)` : "all deletion audit-fix tests pass");
process.exit(fail ? 1 : 0);
