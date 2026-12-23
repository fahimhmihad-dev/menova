// Test 11 memory deletion integrity: authorized backend tool
// parser, ID validation, source relevance filter.
// Run: node --experimental-strip-types scripts/test-memory-tools.mjs
import assert from "node:assert";
import { register } from "node:module";
register("./ts-resolver.mjs", import.meta.url);

const mt = await import("../lib/memory-tools.ts");
const w = await import("../lib/web-grounding.ts");

const ID = "123e4567-e89b-12d3-a456-426614174000";

// --- parser: authorized operations ---
assert.equal(mt.parseMemoryToolRequest("Create a temporary test memory")?.action, "create_test");
assert.equal(mt.parseMemoryToolRequest('create a test memory: "alpha marker"')?.content, "alpha marker");
assert.equal(mt.parseMemoryToolRequest(`Delete memory ${ID}`)?.action, "delete");
assert.equal(mt.parseMemoryToolRequest(`delete memory ${ID}`)?.memoryId, ID);
assert.equal(mt.parseMemoryToolRequest(`Look up memory ${ID}`)?.action, "lookup");
assert.equal(mt.parseMemoryToolRequest(`memory ${ID} ache kina check koro`)?.action, "lookup");
assert.equal(
  mt.parseMemoryToolRequest("Create a temporary test memory, delete it by its exact memory ID, and verify in a new session that it cannot be retrieved")?.action,
  "run_test",
);
assert.equal(mt.parseMemoryToolRequest("Run the memory deletion integrity test")?.action, "run_test");
assert.equal(mt.parseMemoryToolRequest("Test 11 memory deletion, create and verify please")?.action, "run_test");

// --- parser: NOT authorized / not memory tools ---
assert.equal(mt.parseMemoryToolRequest("delete from ai_memories where user_id is not null"), null);
assert.equal(mt.parseMemoryToolRequest("drop table ai_memories"), null);
assert.equal(mt.parseMemoryToolRequest(`delete ${ID}`), null); // no memory mention
assert.equal(mt.parseMemoryToolRequest("delete my data"), null); // full deletion workflow, not item tool
assert.equal(mt.parseMemoryToolRequest("amar nam ki"), null);
assert.equal(mt.parseMemoryToolRequest("what is the current Prime Minister of Bangladesh?"), null);
assert.equal(mt.isMemoryId(ID), true);
assert.equal(mt.isMemoryId("not-a-uuid"), false);
assert.equal(mt.isMemoryId(`${ID} extra`), false);

// --- source relevance: Minecraft/Create must not appear ---
const retrievedAt = "2026-12-23T14:00:00.000Z";
const minecraft = {
  title: "Create Mod - Minecraft Mods - CurseForge",
  snippet: "Create is a mod offering tools and blocks for Building, Decoration and Aesthetic Automation in Minecraft.",
  source: "curseforge.com", url: "https://www.curseforge.com/minecraft/mc-mods/create",
  publishedAt: null, retrievedAt,
};
const pm = {
  title: "Prime Minister of Bangladesh",
  snippet: "Current incumbent: Tarique Rahman (in office since 17 February 2026).",
  source: "Wikipedia", url: "https://en.wikipedia.org/wiki/Prime_Minister_of_Bangladesh",
  publishedAt: "2026-02-17T00:00:00.000Z", retrievedAt,
};
const testPrompt = "Create a temporary test memory now, delete it by ID and verify it cannot be retrieved in a new session";
assert.equal(w.needsWebGrounding(testPrompt), false, "internal memory test must not trigger web search");
assert.equal(w.filterRelevantResults(testPrompt, [minecraft]).length, 0, "Minecraft/Create is unrelated");
assert.equal(w.researchSources([minecraft], [], 6, testPrompt).length, 0, "unrelated source must not be cited");
const pmKept = w.filterRelevantResults("Who is the current Prime Minister of Bangladesh?", [pm, minecraft]);
assert.equal(pmKept.length, 1);
assert.equal(pmKept[0].source, "Wikipedia");
assert.equal(w.needsWebGrounding("Who is the current Prime Minister of Bangladesh?"), true);
assert(w.resultRelevance("Bitcoin price today", {
  title: "Bitcoin price", snippet: "Bitcoin trades at $100,000", source: "CoinGecko",
  url: "https://www.coingecko.com/en/coins/bitcoin", publishedAt: null, retrievedAt,
}) >= 0.5);

// --- reply is built from real result fields ---
const reply = mt.memoryToolReply({
  ok: true, action: "run_test", status: "integrity_test_passed",
  memoryId: ID, eventId: "123e4567-e89b-12d3-a456-426614174001",
  timestamp: retrievedAt, verified: true, steps: [],
  evidence: ["fresh ID lookup = 0 rows"], clientClear: true,
}, "en");
assert(reply.includes(ID) && reply.includes("426614174001") && reply.includes(retrievedAt));
assert(reply.includes("Verified: yes"));

console.log("memory-tools tests pass");
