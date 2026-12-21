/** Live web grounding for date-sensitive questions (server-side only).
 *  No API key: DuckDuckGo HTML, Bing RSS and Wikipedia search in
 *  parallel, each with a short timeout. Results are injected into
 *  the system context so the model answers from current sources
 *  instead of stale training data. Provider names never reach UI. */

export interface WebResult { title: string; snippet: string; source: string; url: string }

const CURRENT_PATTERNS: RegExp[] = [
  /\b(now|today|current(ly)?|latest|recent(ly)?|this (week|month|year)|202[5-9]|203\d)\b/i,
  /\b(prime minister|president|chief adviser|minister|government|election|parliament)\b/i,
  /\b(news|headline|weather|temperature|forecast|price|rate|exchange|dollar|gold|score|match result|won|winner|champion)\b/i,
  /\b(who is|who's|ke|kake)\b.*\b(pm|prime minister|president|minister)\b/i,
  // Banglish
  /\b(ekhon|ajke|ajker|bortoman|bartaman|shesh|sorbo?shesh|khabar|khobor|dam koto|abohawa|prodhan montri|rashtropoti|nirbachon|sorkar)\b/i,
  // Bangla script
  /(এখন|আজকে|আজকের|বর্তমান|সর্বশেষ|খবর|দাম কত|আবহাওয়া|প্রধানমন্ত্রী|রাষ্ট্রপতি|নির্বাচন|সরকার|কে জিত)/,
];

export function needsWebGrounding(message: string): boolean {
  const m = message.trim();
  if (m.length < 3) return false;
  return CURRENT_PATTERNS.some((re) => re.test(m));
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
    if (host.includes("prothomalo")) return "Prothom Alo";
    if (host.includes("thedailystar")) return "The Daily Star";
    if (host.includes("bdnews24")) return "bdnews24";
    if (host.includes("bbc")) return "BBC";
    if (host.includes("reuters")) return "Reuters";
    return host;
  } catch { return "Web"; }
}

async function fetchText(url: string, timeoutMs = 5000): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; MenovaAI/1.0)", Accept: "text/html,application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.text();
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
    if (title && snippet) out.push({ title, snippet: snippet.slice(0, 400), source: sourceName(url), url });
  }
  return out;
}

async function bingRss(q: string): Promise<WebResult[]> {
  const xml = await fetchText(`https://www.bing.com/search?format=rss&q=${encodeURIComponent(q)}`);
  const out: WebResult[] = [];
  const re = /<item><title>([\s\S]*?)<\/title><link>([\s\S]*?)<\/link><description>([\s\S]*?)<\/description>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) && out.length < 5) {
    const title = decodeEntities(m[1]);
    const url = decodeEntities(m[2]);
    const snippet = decodeEntities(m[3]);
    if (title && snippet) out.push({ title, snippet: snippet.slice(0, 400), source: sourceName(url), url });
  }
  return out;
}

async function wikipedia(q: string): Promise<WebResult[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&srlimit=4`;
  const text = await fetchText(url);
  const data = JSON.parse(text) as { query?: { search?: { title: string; snippet: string; timestamp?: string }[] } };
  return (data.query?.search ?? []).map((r) => ({
    title: r.title,
    snippet: decodeEntities(r.snippet).slice(0, 400),
    source: "Wikipedia",
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, "_"))}`,
  })).filter((r) => r.snippet.length > 20);
}

export async function searchWeb(query: string): Promise<WebResult[]> {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 200);
  const settled = await Promise.allSettled([duckDuckGo(q), wikipedia(q), bingRss(q)]);
  const all: WebResult[] = [];
  // Prefer DDG, then Wikipedia (reliable for current office-holders), then Bing.
  for (const s of settled) if (s.status === "fulfilled") all.push(...s.value);
  const seen = new Set<string>();
  return all.filter((r) => {
    const k = r.title.toLowerCase().slice(0, 60);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 6);
}

export function dhakaToday(): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka", weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(new Date());
}

export function groundingContext(results: WebResult[]): string {
  const today = dhakaToday();
  if (!results.length) {
    return `\n\nCurrent date (Asia/Dhaka): ${today}. The user's question is date-sensitive but live web search returned no results. Answer carefully and clearly note the information may be outdated; do not present old facts as current.`;
  }
  const lines = results.map((r, i) => `[${i + 1}] ${r.title} (${r.source}): ${r.snippet}`).join("\n");
  return `\n\nCurrent date (Asia/Dhaka): ${today}.\nLive web search results fetched just now for the user's date-sensitive question:\n${lines}\n\nAnswer using these search results as the source of truth for current facts — they override your training data. Mention the source name naturally (e.g. "according to Wikipedia"). If results conflict or don't answer the question, say so honestly instead of guessing.`;
}
