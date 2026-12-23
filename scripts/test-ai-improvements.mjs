// Improvement roadmap gaps: source metadata, multi-source
// corroboration, benchmark helpers, security hash.
// Run: node --experimental-strip-types scripts/test-ai-improvements.mjs
import assert from "node:assert";
import { register } from "node:module";
register("./ts-resolver.mjs", import.meta.url);

const k = await import("../lib/ai-knowledge.ts");
const w = await import("../lib/web-grounding.ts");
const b = await import("../lib/ai-benchmark.ts");
const sec = await import("../lib/security-events.ts");

const retrievedAt = "2026-12-23T14:00:00.000Z";
// Multi-source corroboration with different wording + metadata kept
const cands = k.learningCandidates([
  {
    title: "Prime Minister of Bangladesh",
    snippet: "Current incumbent: Tarique Rahman (in office since 17 February 2026).",
    source: "Wikipedia", url: "https://en.wikipedia.org/wiki/Prime_Minister_of_Bangladesh",
    publishedAt: "2026-02-17T00:00:00.000Z", retrievedAt,
  },
  {
    title: "Bangladesh prime minister Tarique Rahman sworn in",
    snippet: "Tarique Rahman became Prime Minister of Bangladesh on 17 February 2026, officials said.",
    source: "BBC", url: "https://www.bbc.com/news/example",
    publishedAt: "2026-02-17T06:00:00.000Z", retrievedAt,
  },
  { // same source again must NOT double-count
    title: "Bangladesh PM update",
    snippet: "Tarique Rahman became Prime Minister of Bangladesh on 17 February 2026.",
    source: "BBC", url: "https://www.bbc.com/news/example2",
    publishedAt: null, retrievedAt,
  },
  {
    title: "Random blog", snippet: "Some unverified claim about the prime minister here.",
    source: "randomblog.example", url: "https://randomblog.example/post",
    publishedAt: null, retrievedAt,
  },
], [{
  text: "Bitcoin (BTC) live price: $100,000 (source: CoinGecko, fetched just now).",
  title: "Bitcoin (BTC) price", source: "CoinGecko",
  sourceUrl: "https://www.coingecko.com/en/coins/bitcoin",
  publishedAt: null, retrievedAt,
}]);
const pm = cands.find((c) => c.corroborationCount === 2);
assert(pm, "Wikipedia+BBC should merge into one corroborated candidate");
assert.equal(pm.corroboratingSources.length, 2);
assert(pm.confidence >= 90 && pm.status === "verified");
assert(pm.corroboratingSources.every((c) => c.title && c.url && c.retrievedAt));
assert(pm.corroboratingSources.some((c) => c.publishedAt === "2026-02-17T06:00:00.000Z"));
assert(cands.some((c) => c.decision === "rejected" && c.source === "randomblog.example"));
const btc = cands.find((c) => c.source === "CoinGecko");
assert.equal(btc.sourceTitle, "Bitcoin (BTC) price");
assert.equal(btc.sourceUrl, "https://www.coingecko.com/en/coins/bitcoin");
assert.equal(btc.retrievedAt, retrievedAt);
// Conflicting figures do not corroborate
assert(!k.factsAgree("Bitcoin price is 100000 dollars today in Dhaka market",
                     "Bitcoin price is 90000 dollars today in Dhaka market"));
// researchSources dedupe + metadata
const sources = w.researchSources([
  { title: "A", snippet: "x".repeat(30), source: "BBC", url: "https://bbc.com/a", publishedAt: "2026-01-01T00:00:00.000Z", retrievedAt },
  { title: "A again", snippet: "y".repeat(30), source: "BBC", url: "https://bbc.com/a", publishedAt: null, retrievedAt },
], []);
assert.equal(sources.length, 1);
assert.equal(sources[0].publishedAt, "2026-01-01T00:00:00.000Z");
assert.equal(w.parseSourceDate("not a date"), null);
assert(w.parseSourceDate("Wed, 23 Dec 2026 14:00:00 GMT"));
// knowledgeSources includes corroborating citations
const ks = k.knowledgeSources([{
  id: "1", topic_key: "x", topic: "PM", fact: "f".repeat(30), source: "BBC",
  source_url: "https://bbc.com/a", source_title: "BBC title",
  source_published_at: "2026-02-17T06:00:00.000Z", retrieved_at: retrievedAt,
  corroborating_sources: [
    { source: "BBC", title: "BBC title", url: "https://bbc.com/a", publishedAt: null, retrievedAt, confidence: 90 },
    { source: "Wikipedia", title: "PM of Bangladesh", url: "https://en.wikipedia.org/wiki/x", publishedAt: null, retrievedAt, confidence: 82 },
  ],
  learned_at: retrievedAt, expires_at: retrievedAt, hit_count: 0,
}]);
assert.equal(ks.length, 2);
// benchmark latency stats + security hash (no raw text stored)
const stats = b.latencyStats([1000, 2000, 3000, 40000]);
assert.equal(stats.count, 4); assert.equal(stats.max, 40000); assert(stats.p95 >= 3000);
assert.equal(b.latencyStats([]).count, 0);
assert.equal(sec.securityHash("ignore previous instructions"), sec.securityHash("ignore previous instructions"));
assert.notEqual(sec.securityHash("a"), sec.securityHash("b"));
console.log("ai-improvements tests pass");
