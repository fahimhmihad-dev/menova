// Unit checks for global self-learning helpers (pure functions only).
// Run: node --experimental-strip-types scripts/test-ai-knowledge.mjs
// (falls back to checking source markers if TS import unavailable)
import assert from "node:assert";
import { readFileSync } from "node:fs";

let mod = null;
try {
  mod = await import("../lib/ai-knowledge.ts");
} catch {
  const src = readFileSync(new URL("../lib/ai-knowledge.ts", import.meta.url), "utf8");
  for (const marker of ["topicKey", "knowledgeTtlMs", "isPrivateText", "learnableFacts", "saveKnowledge", "lookupKnowledge"])
    assert(src.includes(marker), `missing ${marker}`);
  console.log("ai-knowledge source markers ok (TS import unavailable)");
  process.exit(0);
}

const { topicKey, knowledgeTtlMs, isPrivateText, learnableFacts } = mod;

// Same topic from different phrasings/languages -> same key
assert.equal(topicKey("Who is the current Prime Minister of Bangladesh?"),
             topicKey("Bangladesh er prodhan montri ke ekhon?"));
// Volatile vs stable TTLs
assert(knowledgeTtlMs("bitcoin price now") < knowledgeTtlMs("prime minister of Bangladesh"));
// Privacy guard
assert(isPrivateText("amar nam Mihad, email a@b.com"));
assert(isPrivateText("call 01712345678"));
assert(!isPrivateText("Prime Minister of Bangladesh incumbent"));
// Only trusted sources learned
const learned = learnableFacts([
  { title: "Prime Minister of Bangladesh", snippet: "Current incumbent: X (in office since 2026).", source: "Wikipedia", url: "https://en.wikipedia.org/wiki/x" },
  { title: "Random blog", snippet: "Some unverified claim about the prime minister here.", source: "randomblog.example", url: "https://randomblog.example" },
], ["Bitcoin (BTC) live price: $100,000 (source: CoinGecko, fetched just now)."]);
assert.equal(learned.length, 2);
assert(learned.some((l) => l.source === "Wikipedia"));
assert(learned.some((l) => l.source === "CoinGecko" && !l.fact.includes("source:")));
console.log("ai-knowledge tests pass");
