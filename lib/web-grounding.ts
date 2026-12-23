/** Live web grounding for date-sensitive questions (server-side only).
 *  Structured live facts first (Wikipedia incumbent infobox, CoinGecko,
 *  exchange-rate / gold APIs), then reformulated web search. Results
 *  are injected as private context; the model must synthesize a clean
 *  answer and never quote the raw result list. */

export interface WebResult {
  title: string; snippet: string; source: string; url: string;
  /** Publication / last-updated date when the source exposes one. */
  publishedAt?: string | null;
  /** When Menova AI fetched this result (ISO). */
  retrievedAt: string;
}
/** Structured live fact with full source metadata for citations. */
export interface LiveFact {
  text: string; title: string; source: string; sourceUrl: string | null;
  publishedAt?: string | null; retrievedAt: string;
}
/** Citation shown to the user + stored with learned knowledge. */
export interface ResearchSource {
  title: string; source: string; url: string | null;
  publishedAt: string | null; retrievedAt: string;
}
export const retrievedNow = () => new Date().toISOString();
export function parseSourceDate(raw: unknown): string | null {
  if (!raw) return null;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
/** Dedupe citations by URL (fallback source+title), newest first kept. */
export function researchSources(
  results: WebResult[] = [], facts: (string | LiveFact)[] = [], limit = 6,
  query?: string,
): ResearchSource[] {
  // When the originating query is known, unrelated search hits are
  // never cited (Test 11: Minecraft/Create sources on a memory
  // deletion test). Structured live facts are always on-topic.
  if (query) results = filterRelevantResults(query, results);
  const out: ResearchSource[] = []; const seen = new Set<string>();
  const push = (r: ResearchSource) => {
    const k = (r.url || `${r.source}:${r.title}`).toLowerCase();
    if (!r.title || seen.has(k) || out.length >= limit) return;
    seen.add(k); out.push(r);
  };
  for (const f of facts) {
    if (typeof f === "string") {
      const src = f.match(/\(source:\s*([^,)]+)/i)?.[1]?.trim() || "Live data";
      push({ title: f.replace(/\s*\(source:[^)]*\)\.?/i, "").slice(0, 120), source: src, url: null, publishedAt: null, retrievedAt: retrievedNow() });
    } else push({ title: f.title, source: f.source, url: f.sourceUrl, publishedAt: f.publishedAt ?? null, retrievedAt: f.retrievedAt });
  }
  for (const r of results)
    push({ title: r.title, source: r.source, url: r.url || null, publishedAt: r.publishedAt ?? null, retrievedAt: r.retrievedAt || retrievedNow() });
  return out;
}

const CURRENT_PATTERNS: RegExp[] = [
  /\b(now|today|current(ly)?|latest|recent(ly)?|this (week|month|year)|202[5-9]|203\d)\b/i,
  /\b(prime minister|president|chief adviser|minister|government|election|parliament|pm)\b/i,
  /\b(news|headline|weather|temperature|forecast|price|rate|exchange|dollar|gold|bitcoin|btc|ethereum|eth|crypto|score|match result|won|winner|champion)\b/i,
  // Banglish
  /\b(ekhon|ajke|ajker|bortoman|bartaman|shesh|sorbo?shesh|khabar|khobor|dam koto|abohawa|tapmatra|brishti|prodhan montri|rashtropoti|nirbachon|sorkar|sonar dam|dollarer dam)\b/i,
  // Bangla script
  /(এখন|আজকে|আজকের|বর্তমান|সর্বশেষ|খবর|দাম কত|আবহাওয়া|তাপমাত্রা|বৃষ্টি|প্রধানমন্ত্রী|রাষ্ট্রপতি|নির্বাচন|সরকার|কে জিত|সোনার দাম|ডলারের দাম|বিটকয়েন)/,
];

export function needsWebGrounding(message: string): boolean {
  const m = message.trim();
  if (m.length < 3) return false;
  // Internal memory-management / deletion / integrity-test requests
  // are backend operations, never web research. Words like
  // "current"/"create"/"now" in them ("create a temporary test
  // memory now, delete it, verify in a new session") previously
  // triggered a web search whose unrelated results (e.g. Minecraft
  // "Create" mod pages) were shown as sources.
  if (/\b(memory|memories)\b|মেমোরি/i.test(m)
    && /\b(delete|remove|erase|create|test|temporary|lookup|look up|verify|integrity|benchmark|muche|মুছে|ডিলিট|টেস্ট)\b/i.test(m)) return false;
  if (/\b(delete|erase|remove)\b[^.?!]{0,40}\b(my|personal)\b[^.?!]{0,30}\b(data|information|history)\b/i.test(m)) return false;
  return CURRENT_PATTERNS.some((re) => re.test(m));
}

/** --- Source relevance filter ---
 *  Search engines happily return pages matching ONE generic word of
 *  a long instruction ("create" -> Minecraft Create mod). A result
 *  is only shown/learned when it actually matches the query's
 *  distinctive terms. Generic instruction/filler words never count
 *  as a match. */
const QUERY_STOP = new Set([
  "the", "a", "an", "is", "are", "was", "were", "what", "who", "when", "where", "why", "how",
  "of", "in", "on", "at", "to", "for", "and", "or", "with", "from", "by", "about", "into",
  "please", "create", "make", "made", "use", "using", "used", "check", "show", "give", "tell",
  "find", "search", "get", "know", "information", "info", "details", "detail", "test", "testing",
  "current", "currently", "today", "now", "latest", "recent", "recently", "new", "ke", "ki",
  "koto", "ekhon", "ajke", "ajker", "bolo", "bolun", "janaw", "amar", "tomar", "আজকে", "এখন",
  "কী", "কে", "কত", "বলো", "আমার", "তোমার",
]);
export function queryTerms(query: string): string[] {
  const words = reformulateQuery(query).toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/)
    .filter((w) => w.length > 2 && !QUERY_STOP.has(w));
  return [...new Set(words)].slice(0, 10);
}
const wordIn = (haystack: string, term: string) =>
  new RegExp(`(^|[^\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}\\p{N}]|$)`, "u").test(haystack);

/** Relevance score 0..1: fraction of distinctive query terms that
 *  appear (whole-word) in title+snippet+url. Title hits weigh more. */
export function resultRelevance(query: string, r: WebResult): number {
  const terms = queryTerms(query);
  if (!terms.length) return 0;
  const title = r.title.toLowerCase();
  const body = `${r.title} ${r.snippet} ${r.url}`.toLowerCase();
  let score = 0;
  for (const t of terms) {
    if (wordIn(title, t)) score += 1;
    else if (wordIn(body, t)) score += 0.6;
  }
  return score / terms.length;
}
export function isRelevantResult(query: string, r: WebResult): boolean {
  const terms = queryTerms(query);
  if (!terms.length) return false;
  const rel = resultRelevance(query, r);
  // One distinctive term: it must appear. Two: at least one strong
  // (title) hit or both in body. Longer queries: >=40% weighted.
  if (terms.length === 1) return rel >= 0.6;
  if (terms.length === 2) return rel >= 0.5;
  return rel >= 0.4;
}
export function filterRelevantResults(query: string, results: WebResult[]): WebResult[] {
  return results.filter((r) => isRelevantResult(query, r));
}

/** Expand abbreviations / Banglish so search engines understand. */
export function reformulateQuery(message: string): string {
  let q = ` ${message.trim()} `;
  const swaps: [RegExp, string][] = [
    [/\bbd\b/gi, "Bangladesh"],
    [/\bpm\b/gi, "Prime Minister"],
    [/\bprodhan montri\b/gi, "Prime Minister"],
    [/(প্রধানমন্ত্রী)/g, "Prime Minister"],
    [/\brashtropoti\b/gi, "President"],
    [/(রাষ্ট্রপতি)/g, "President"],
    [/\bekhon\b/gi, "current"],
    [/(এখন|বর্তমান)/g, "current"],
    [/\bajke(r)?\b/gi, "today"],
    [/(আজকে|আজকের)/g, "today"],
    [/\bke\b/gi, "who is"],
    [/\bbtc\b/gi, "Bitcoin"],
    [/\beth\b/gi, "Ethereum"],
  ];
  for (const [re, to] of swaps) q = q.replace(re, to);
  q = q.replace(/\s+/g, " ").trim().slice(0, 200);
  // Political-leader questions: search the office, not the phrasing.
  if (/prime minister/i.test(q) && /bangladesh/i.test(q)) return "Prime Minister of Bangladesh incumbent current";
  if (/president/i.test(q) && /bangladesh/i.test(q)) return "President of Bangladesh incumbent current";
  if (/bitcoin/i.test(q)) return "Bitcoin price USD today";
  return q;
}

function decodeEntities(s: string): string {
  return s
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

function sourceName(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (host.includes("wikipedia")) return "Wikipedia";
    if (host.includes("britannica")) return "Britannica";
    if (host.includes("prothomalo")) return "Prothom Alo";
    if (host.includes("thedailystar")) return "The Daily Star";
    if (host.includes("bdnews24")) return "bdnews24";
    if (host.includes("bbc")) return "BBC";
    if (host.includes("reuters")) return "Reuters";
    if (host.includes("coingecko")) return "CoinGecko";
    if (host.includes("coinmarketcap")) return "CoinMarketCap";
    return host;
  } catch { return "Web"; }
}

async function fetchText(url: string, timeoutMs = 6000): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; MenovaAI/1.0)", Accept: "text/html,application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.text();
}

async function fetchJson(url: string, timeoutMs = 6000): Promise<unknown> {
  return JSON.parse(await fetchText(url, timeoutMs));
}

async function duckDuckGo(q: string): Promise<WebResult[]> {
  const html = await fetchText(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`);
  const out: WebResult[] = [];
  const re = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && out.length < 5) {
    let url = decodeEntities(m[1]);
    const uddg = url.match(/uddg=([^&]+)/);
    if (uddg) url = decodeURIComponent(uddg[1]);
    if (url.startsWith("//")) url = "https:" + url;
    const title = decodeEntities(m[2]);
    const snippet = decodeEntities(m[3]);
    if (title && snippet) out.push({ title, snippet: snippet.slice(0, 400), source: sourceName(url), url, publishedAt: null, retrievedAt: retrievedNow() });
  }
  return out;
}

async function bingRss(q: string): Promise<WebResult[]> {
  const xml = await fetchText(`https://www.bing.com/search?format=rss&q=${encodeURIComponent(q)}`);
  const out: WebResult[] = [];
  const re = /<item><title>([\s\S]*?)<\/title><link>([\s\S]*?)<\/link><description>([\s\S]*?)<\/description>(?:<pubDate>([\s\S]*?)<\/pubDate>)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) && out.length < 5) {
    const title = decodeEntities(m[1]);
    const url = decodeEntities(m[2]);
    const snippet = decodeEntities(m[3]);
    if (title && snippet) out.push({ title, snippet: snippet.slice(0, 400), source: sourceName(url), url, publishedAt: parseSourceDate(m[4] ? decodeEntities(m[4]) : null), retrievedAt: retrievedNow() });
  }
  return out;
}

async function wikipediaSearch(q: string): Promise<WebResult[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&srlimit=4`;
  const data = (await fetchJson(url)) as { query?: { search?: { title: string; snippet: string; timestamp?: string }[] } };
  return (data.query?.search ?? []).map((r) => ({
    title: r.title,
    snippet: decodeEntities(r.snippet).slice(0, 400),
    source: "Wikipedia",
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, "_"))}`,
    publishedAt: parseSourceDate(r.timestamp),
    retrievedAt: retrievedNow(),
  })).filter((r) => r.snippet.length > 20);
}

/** Wikipedia REST summary + infobox incumbent for an office page.
 *  The summary extract alone often omits the incumbent's name, so
 *  parse `incumbent = [[Name]]` / `incumbent_since` from wikitext. */
async function wikipediaOffice(title: string): Promise<WebResult[]> {
  const out: WebResult[] = [];
  const slug = title.replace(/ /g, "_");
  const [summary, wikitext] = await Promise.allSettled([
    fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`),
    fetchJson(`https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(slug)}&prop=wikitext&section=0&format=json`),
  ]);
  let incumbent = "";
  let since = "";
  if (wikitext.status === "fulfilled") {
    const wt = ((wikitext.value as { parse?: { wikitext?: { "*"?: string } } }).parse?.wikitext?.["*"] ?? "");
    incumbent = (wt.match(/\|\s*incumbent\s*=\s*\[\[([^\]|]+)/)?.[1] ?? "").trim();
    since = (wt.match(/\|\s*incumbent_since\s*=\s*([^\n|]+)/)?.[1] ?? "").replace(/\[\[|\]\]/g, "").trim();
  }
  const extract = summary.status === "fulfilled"
    ? String((summary.value as { extract?: string }).extract ?? "").slice(0, 500)
    : "";
  const publishedAt = summary.status === "fulfilled"
    ? parseSourceDate((summary.value as { timestamp?: string }).timestamp) : null;
  if (incumbent) {
    out.push({
      title,
      snippet: `Current incumbent: ${incumbent}${since ? ` (in office since ${since})` : ""}. ${extract}`,
      source: "Wikipedia",
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(slug)}`,
      publishedAt, retrievedAt: retrievedNow(),
    });
  } else if (extract) {
    out.push({ title, snippet: extract, source: "Wikipedia", url: `https://en.wikipedia.org/wiki/${encodeURIComponent(slug)}`, publishedAt, retrievedAt: retrievedNow() });
  }
  return out;
}

function officeTitles(message: string): string[] {
  const q = reformulateQuery(message);
  const titles: string[] = [];
  if (/prime minister/i.test(q) && /bangladesh/i.test(q)) {
    titles.push("Prime Minister of Bangladesh", "List of prime ministers of Bangladesh");
  }
  if (/president/i.test(q) && /bangladesh/i.test(q)) titles.push("President of Bangladesh");
  return titles;
}

/** Score: encyclopedia/news first, snippets with names + dates up,
 *  stale interim-era snippets down for current-office questions. */
function scoreResult(r: WebResult, query: string): number {
  let s = 0;
  const text = `${r.title} ${r.snippet}`;
  if (r.source === "Wikipedia" || r.source === "Britannica") s += 50;
  if (["BBC", "Reuters", "Prothom Alo", "The Daily Star", "bdnews24"].includes(r.source)) s += 30;
  if (/current incumbent/i.test(text)) s += 100;
  if (/\b(20(25|26|27))\b/.test(text)) s += 15;
  if (/\b(since|sworn in|took office|appointed)\b/i.test(text)) s += 10;
  if (/prime minister/i.test(query) && /interim|chief adviser|caretaker/i.test(text) && !/current incumbent/i.test(text)) s -= 25;
  if (/coinmarketcmp|pricescript error/i.test(text)) s -= 60;
  return s;
}

export async function searchWeb(query: string): Promise<WebResult[]> {
  const q = reformulateQuery(query);
  const jobs: Promise<WebResult[]>[] = [duckDuckGo(q), wikipediaSearch(q), bingRss(q)];
  for (const t of officeTitles(query)) jobs.push(wikipediaOffice(t));
  const settled = await Promise.allSettled(jobs);
  const all: WebResult[] = [];
  for (const s of settled) if (s.status === "fulfilled") all.push(...s.value);
  const seen = new Set<string>();
  // Relevance gate first: an unrelated hit (matching only a generic
  // word like "create") must never be injected, cited, or learned.
  // If everything is filtered out, returning [] is the honest
  // outcome — the caller then says lookup returned nothing.
  return filterRelevantResults(query, all)
    .sort((a, b) => scoreResult(b, q) - scoreResult(a, q))
    .filter((r) => {
      const k = r.title.toLowerCase().slice(0, 60);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 6);
}

/** Structured live facts (exact numbers, no snippet guessing). */
export async function liveFacts(message: string): Promise<LiveFact[]> {
  const m = message.toLowerCase();
  const facts: LiveFact[] = [];
  const jobs: Promise<void>[] = [];

  const coins: [RegExp, string, string][] = [
    [/\b(bitcoin|btc|বিটকয়েন)\b/i, "bitcoin", "Bitcoin (BTC)"],
    [/\b(ethereum|eth)\b/i, "ethereum", "Ethereum (ETH)"],
    [/\b(solana|sol)\b/i, "solana", "Solana (SOL)"],
    [/\b(dogecoin|doge)\b/i, "dogecoin", "Dogecoin (DOGE)"],
    [/\b(xrp|ripple)\b/i, "ripple", "XRP"],
  ];
  const wanted = coins.filter(([re]) => re.test(m));
  if (wanted.length) {
    jobs.push((async () => {
      const ids = wanted.map(([, id]) => id).join(",");
      const data = (await fetchJson(
        `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd,bdt&include_24hr_change=true`,
      )) as Record<string, { usd?: number; bdt?: number; usd_24h_change?: number }>;
      for (const [, id, label] of wanted) {
        const d = data[id];
        if (d?.usd) {
          const chg = typeof d.usd_24h_change === "number"
            ? `, 24h change ${d.usd_24h_change >= 0 ? "+" : ""}${d.usd_24h_change.toFixed(2)}%` : "";
          facts.push({
            text: `${label} live price: $${d.usd.toLocaleString("en-US")}${d.bdt ? ` (approx ৳${Math.round(d.bdt).toLocaleString("en-US")})` : ""}${chg} (source: CoinGecko, fetched just now).`,
            title: `${label} price`, source: "CoinGecko",
            sourceUrl: `https://www.coingecko.com/en/coins/${id}`,
            publishedAt: null, retrievedAt: retrievedNow(),
          });
        }
      }
    })());
  }

  if (/\b(dollar|usd|exchange rate|taka|bdt)\b|ডলার/.test(m) && /\b(price|rate|dam|koto|now|today|current)\b|দাম|কত/.test(m)) {
    jobs.push((async () => {
      const data = (await fetchJson("https://open.er-api.com/v6/latest/USD")) as {
        rates?: Record<string, number>; time_last_update_utc?: string;
      };
      const bdt = data.rates?.BDT;
      if (bdt) facts.push({
        text: `USD to BDT exchange rate: 1 USD = ৳${bdt.toFixed(2)} (source: ExchangeRate-API, updated ${data.time_last_update_utc ?? "today"}).`,
        title: "USD to BDT exchange rate", source: "ExchangeRate-API",
        sourceUrl: "https://www.exchangerate-api.com/",
        publishedAt: parseSourceDate(data.time_last_update_utc), retrievedAt: retrievedNow(),
      });
    })());
  }

  if (/\b(gold|sona|shona)\b|সোনা/.test(m)) {
    jobs.push((async () => {
      const [gold, fx] = await Promise.all([
        fetchJson("https://api.gold-api.com/price/XAU") as Promise<{ price?: number }>,
        fetchJson("https://open.er-api.com/v6/latest/USD").catch(() => null) as Promise<{ rates?: Record<string, number> } | null>,
      ]);
      if (gold.price) {
        const perGram = gold.price / 31.1035;
        const bdt = fx?.rates?.BDT;
        facts.push({
          text: `Gold live price: $${gold.price.toLocaleString("en-US", { maximumFractionDigits: 2 })} per troy ounce, about $${perGram.toFixed(2)} per gram${bdt ? ` (approx ৳${Math.round(perGram * bdt).toLocaleString("en-US")} per gram at 1 USD = ৳${bdt.toFixed(2)})` : ""} (source: Gold-API, fetched just now). Local jeweller prices in Bangladesh differ with making charges and purity.`,
          title: "Gold price (XAU)", source: "Gold-API",
          sourceUrl: "https://gold-api.com/",
          publishedAt: null, retrievedAt: retrievedNow(),
        });
      }
    })());
  }

  await Promise.allSettled(jobs);
  return facts;
}

export function dhakaToday(): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka", weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(new Date());
}

export function groundingContext(results: WebResult[], facts: (string | LiveFact)[] = []): string {
  const today = dhakaToday();
  const rules = `
How to answer (strict):
- NEVER quote, list, or mention raw search results, result numbers, or phrases like "Live web search results fetched". The context below is private — synthesize a clean, direct answer in your own words, like a knowledgeable assistant.
- Start current-fact answers with a date line when useful, e.g. "As of ${today}, ...".
- Search results and live facts below OVERRIDE your training data. If a snippet names a person as the current holder of an office, answer that name directly and confidently — do not hedge with older interim/caretaker arrangements.
- Source citations (title, source, link, date) are shown to the user separately under your reply — do not paste URLs or bracketed result numbers in the answer text; mention a source name only naturally and briefly if useful.
- For prices, give the exact live figure first, then the 24h change; do not invent or round to a different number.
- NEVER say you don't have live/real-time access, can't browse, or ask the user for their city/location for weather — if no city is named, assume Dhaka, Bangladesh and answer for Dhaka.`;
  if (!results.length && !facts.length) {
    return `\n\nCurrent date (Asia/Dhaka): ${today}. The user's question is date-sensitive but live lookup returned nothing.${rules}\n- Clearly note the information may be outdated; do not present old facts as current.`;
  }
  const factLines = facts.length ? `\nLive facts (exact, fetched just now):\n${facts.map((f) => `- ${typeof f === "string" ? f : f.text}`).join("\n")}` : "";
  const lines = results.length
    ? `\nBackground snippets (private context, do not quote; prefer facts corroborated by multiple independent sources below and note disagreement honestly):\n${results.map((r) => `- ${r.title} (${r.source}${r.publishedAt ? `, ${r.publishedAt.slice(0, 10)}` : ""}): ${r.snippet}`).join("\n")}`
    : "";
  return `\n\nCurrent date (Asia/Dhaka): ${today}.${factLines}${lines}\n${rules}`;
}

/** Safety net: strip any leaked raw-search preamble from a reply. */
export function cleanGroundedReply(reply: string): string {
  return reply
    .replace(/^\s*Live web search results fetched[^\n]*\n?/i, "")
    .replace(/^\s*\[\d+\][^\n]*\n/gm, "")
    .trim();
}
