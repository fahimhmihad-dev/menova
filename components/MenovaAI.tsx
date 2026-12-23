"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import katex from "katex";
import ThemeToggle from "@/components/ThemeToggle";
import ImageEditor from "@/components/ImageEditor";
import PasswordInput from "@/components/PasswordInput";
import { getBrowserSupabase, friendlyAuthError } from "@/lib/supabase-browser";
import { useBotCheck } from "@/components/BotCheck";
import { isDisposableEmail, DISPOSABLE_EMAIL_ERROR } from "@/lib/bot-guard";
import { isAttachedImageEditRequest } from "@/lib/image-intent";
import { fitImageAspectClient, outpaintInstruction, parseResizeRequest } from "@/lib/image-resize";
import { deleteAllChatImages, loadChatImages, pruneChatImages, saveChatImages } from "@/lib/chat-image-store";

/** Menova AI (/ai) — ChatGPT-style chat interface in Menova branding.
 *  Sidebar (new chat, localStorage history, live daily quota widget),
 *  message thread with markdown + code copy, rounded composer.
 *  Backend: POST /api/ai/chat, GET /api/ai/quota. */

interface MsgSource { title: string; source: string; url: string | null; publishedAt: string | null; retrievedAt: string }
interface Msg { role: "user" | "assistant"; content: string; image?: string; imageId?: string; video?: string; memoryUpdated?: boolean; feedback?: 1 | -1; sources?: MsgSource[];
  /** Image Engine V2 version history: an edited result keeps its
   *  untouched original (IndexedDB via originalImageId) so the user
   *  can flip Before/After and re-edit from either version. */
  originalImage?: string; originalImageId?: string; imageVersion?: number; editInstruction?: string }
const fmtSourceDate = (iso: string | null) => iso
  ? new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" })
  : null;
interface Attachment { kind: "image" | "text"; name: string; dataUrl?: string; text?: string }
interface Chat { id: string; title: string; messages: Msg[]; updatedAt: number }
interface Quota { limit: number; used: number; remaining: number; resetAt: string; tracked: boolean }
interface AiUser { id: string; email: string; name: string }
type AuthMode = "login" | "signup";

// Legacy shared keys (pre-privacy-fix). Migrated once to the first
// logged-in user, then removed — never shown to guests/other users.
const LEGACY_STORE_KEY = "menova-ai-chats";
const LEGACY_LIBRARY_KEY = "menova-ai-library";
const storeKeyFor = (uid: string) => `menova-ai-chats:${uid}`;
const libraryKeyFor = (uid: string) => `menova-ai-library:${uid}`;
interface LibraryItem extends Attachment { id: string; addedAt: number }

/** Claude-style time-based greeting, in the visitor's local time. */
function timeGreeting(date: Date, firstName?: string): string {
  const h = date.getHours();
  if (h >= 22 || h < 5) return "Hello, night owl";
  const base = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  return firstName ? `${base}, ${firstName}` : base;
}

const SUGGESTIONS = [
  { icon: "🎨", title: "Create an image", sub: "Describe it and I will draw it for you", image: true },
  { icon: "💡", title: "Give me a business idea", sub: "Online business in Bangladesh on a small budget" },
  { icon: "📝", title: "Write a Facebook caption", sub: "A selling caption for my product" },
  { icon: "💻", title: "Explain this code", sub: "Any HTML, CSS or JavaScript problem" },
  { icon: "🌐", title: "Translate to English", sub: "Turn my text into professional English" },
];

/* ---------- tiny safe markdown renderer (no innerHTML) ---------- */


function MathTex({ tex, display }: { tex: string; display?: boolean }) {
  let html = "";
  try {
    html = katex.renderToString(tex.trim(), { displayMode: Boolean(display), throwOnError: false, strict: false });
  } catch {
    return <code className="maiInlineCode">{tex}</code>;
  }
  return display
    ? <div className="maiMathBlock" dangerouslySetInnerHTML={{ __html: html }} />
    : <span className="maiMathInline" dangerouslySetInnerHTML={{ __html: html }} />;
}

function looksMath(t: string): boolean {
  const c = t.trim();
  if (!c || c.length > 400) return false;
  return /\\[a-zA-Z]+|[_^{}]/.test(c) || /^[a-zA-Z](\s*[=+<>\-*/]\s*[^\s]+)?$/.test(c) || /\d\s*[=+<>]\s*\d/.test(c) || /[a-zA-Z]\s*[=+<>]\s*\d/.test(c);
}

function inline(text: string, keyBase: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const re = /(\$\$[^$]+\$\$|\\\([^)]+\\\)|\$[^$\n]+\$|\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${keyBase}-${i++}`;
    if (tok.startsWith("$$") && tok.endsWith("$$")) parts.push(<MathTex key={k} tex={tok.slice(2, -2)} />);
    else if (tok.startsWith("\\(")) parts.push(<MathTex key={k} tex={tok.slice(2, -2)} />);
    else if (tok.startsWith("$") && tok.endsWith("$") && looksMath(tok.slice(1, -1))) parts.push(<MathTex key={k} tex={tok.slice(1, -1)} />);
    else if (tok.startsWith("**")) parts.push(<strong key={k}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("`")) parts.push(<code key={k} className="maiInlineCode">{tok.slice(1, -1)}</code>);
    else {
      const mm = tok.match(/\[([^\]]+)\]\(([^)\s]+)\)/);
      if (mm && /^https?:\/\//.test(mm[2]))
        parts.push(<a key={k} href={mm[2]} target="_blank" rel="noreferrer">{mm[1]}</a>);
      else parts.push(tok);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="maiCode">
      <div className="maiCodeHead">
        <span>{lang || "code"}</span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(code).catch(() => {});
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          }}
        >
          {copied ? "✓ Copied" : "Copy"}
        </button>
      </div>
      <pre><code>{code}</code></pre>
    </div>
  );
}


/* ---------- structured weather card ----------
 * Server (lib/weather.ts) prefixes weather replies with a marker
 * line carrying JSON; render it as a card, markdown below the
 * marker stays as plain-text fallback. */
interface WeatherData {
  v: number; place: string; intro: string; liveLabel: string;
  emoji: string; temp: string; condition: string;
  feelsLabel: string; feels: string;
  highLabel: string; high: string | null;
  lowLabel: string; low: string | null;
  rainLabel: string; rain: string | null;
  conditionLabel: string;
  humidityLabel: string; humidity: string;
  windLabel: string; wind: string;
  tomorrowLabel: string; tomorrow: string | null;
  updated: string; summary: string;
}

function parseWeather(text: string): WeatherData | null {
  const m = text.match(/^<!--menova-weather:(\{.*\})-->\s*\n?/);
  if (!m) return null;
  try {
    const w = JSON.parse(m[1]) as WeatherData;
    return w && w.v === 1 && w.place && w.temp ? w : null;
  } catch { return null; }
}

function WeatherCard({ w }: { w: WeatherData }) {
  const cells: { label: string; value: string; wide?: boolean }[] = [];
  if (w.high) cells.push({ label: w.highLabel, value: w.high });
  if (w.low) cells.push({ label: w.lowLabel, value: w.low });
  if (w.rain) cells.push({ label: w.rainLabel, value: w.rain });
  cells.push({ label: w.conditionLabel, value: w.condition });
  cells.push({ label: w.humidityLabel, value: w.humidity });
  cells.push({ label: w.windLabel, value: w.wind });
  if (w.tomorrow) cells.push({ label: w.tomorrowLabel, value: w.tomorrow, wide: true });
  return (
    <div className="maiWeatherWrap">
      <p className="maiWeatherIntro">{w.intro}</p>
      <section className="maiWeather" aria-label={`${w.liveLabel}: ${w.place}, ${w.temp}, ${w.condition}`}>
        <header className="maiWeatherHead">
          <strong>{w.place}</strong>
          <span className="maiWeatherLive"><i aria-hidden="true" />{w.liveLabel}</span>
        </header>
        <div className="maiWeatherMain">
          <span className="maiWeatherIcon" aria-hidden="true">{w.emoji}</span>
          <div className="maiWeatherNow">
            <span className="maiWeatherTemp">{w.temp}</span>
            <span className="maiWeatherCond">{w.condition}</span>
            <span className="maiWeatherFeels">{w.feelsLabel} {w.feels}</span>
          </div>
        </div>
        <dl className="maiWeatherGrid">
          {cells.map((c) => (
            <div key={c.label} className={c.wide ? "maiWeatherCell wide" : "maiWeatherCell"}>
              <dt>{c.label}</dt>
              <dd>{c.value}</dd>
            </div>
          ))}
        </dl>
        <p className="maiWeatherUpdated">{w.updated}</p>
      </section>
      {w.summary && <p className="maiWeatherSummary">{w.summary}</p>}
    </div>
  );
}

function Markdown({ text }: { text: string }) {
  const weather = parseWeather(text);
  if (weather) return <WeatherCard w={weather} />;
  if (text.startsWith("<!--menova-weather:")) text = text.replace(/^<!--menova-weather:.*-->\s*\n?/, "");
  const blocks: React.ReactNode[] = [];
  const lines = text.split("\n");
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith("$$") || line.trim().startsWith("\\[")) {
      const closer = line.trim().startsWith("$$") ? "$$" : "\\]";
      const first = line.trim().slice(2);
      if (first.endsWith(closer) && first.length > 2) {
        blocks.push(<MathTex key={key++} tex={first.slice(0, -2)} display />);
        i++;
      } else {
        const buf: string[] = first ? [first] : [];
        i++;
        while (i < lines.length && !lines[i].includes(closer)) buf.push(lines[i++]);
        if (i < lines.length) { const tail = lines[i].split(closer)[0]; if (tail.trim()) buf.push(tail); i++; }
        blocks.push(<MathTex key={key++} tex={buf.join("\n")} display />);
      }
    } else if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) buf.push(lines[i++]);
      i++;
      blocks.push(<CodeBlock key={key++} lang={lang} code={buf.join("\n")} />);
    } else if (/^#{1,3}\s/.test(line)) {
      const level = line.match(/^#+/)![0].length;
      const Tag = (`h${level + 2}`) as "h3" | "h4" | "h5";
      blocks.push(<Tag key={key++}>{inline(line.replace(/^#+\s/, ""), `h${key}`)}</Tag>);
      i++;
    } else if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i]))
        items.push(lines[i++].replace(/^\s*[-*]\s+/, ""));
      blocks.push(
        <ul key={key++}>
          {items.map((it, j) => <li key={j}>{inline(it, `li${key}-${j}`)}</li>)}
        </ul>,
      );
    } else if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i]))
        items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ""));
      blocks.push(
        <ol key={key++}>
          {items.map((it, j) => <li key={j}>{inline(it, `ol${key}-${j}`)}</li>)}
        </ol>,
      );
    } else if (!line.trim()) {
      i++;
    } else {
      const buf: string[] = [line];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].trim().startsWith("```") &&
        !lines[i].trim().startsWith("$$") &&
        !/^#{1,3}\s/.test(lines[i]) &&
        !/^\s*[-*]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i])
      ) buf.push(lines[i++]);
      blocks.push(<p key={key++}>{inline(buf.join(" "), `p${key}`)}</p>);
    }
  }
  return <div className="maiMd">{blocks}</div>;
}


/** Image-generation intent in any phrasing/language, e.g.
 *  "can you generate a image of that", "ekta chobi banaw",
 *  "draw it", "ছবি বানিয়ে দাও". Excludes how/what/code questions
 *  ABOUT images so those still get text answers. */
function isImageGenerationRequest(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || t.length > 500) return false;
  if (/\b(code|function|program|script|tutorial|how to|how do|what is|why|explain|difference)\b|কোড|কীভাবে|কেন/.test(t)
      && !/\b(can you|could you|please)\b/.test(t)) return false;
  const noun = /\b(image|picture|photo|drawing|illustration|poster|logo|diagram|artwork|wallpaper|portrait|model|chobi|chhobi)\b|ছবি|চিত্র|পোস্টার|লোগো|ডায়াগ্রাম/.test(t);
  const verb = /\b(generate|create|make|draw|design|render|paint|show me|give me|banaw|banao|baniye|banaiya|eke|ankho|daw|dao)\b|বানাও|বানিয়ে|তৈরি কর|আঁকো|এঁকে|দাও/.test(t);
  const ask = /\b(can you|could you|will you|please|plz)\b/.test(t);
  if (noun && (verb || ask)) return true;
  // Broad visual-subject requests with no image noun:
  // "make a girl model", "show me a red car", "draw the Eiffel Tower".
  const nonVisual = /\b(plan|list|website|web ?site|app|application|code|game|calculator|decision|schedule|budget|resume|cv|email|letter|essay|story|poem|song|account|password|money|profit|business|strategy|summary|note|table|chart of accounts)\b/.test(t);
  const visualSubject = /\b(girl|boy|man|woman|men|women|model|person|people|baby|child|dog|cat|bird|horse|lion|tiger|elephant|animal|car|bike|motorcycle|house|building|city|village|mountain|beach|forest|sunset|sunrise|flower|tree|food|burger|pizza|coffee|dress|saree|outfit|fashion|portrait|face|landscape|scene|character|robot|dragon|superhero|princess|king|queen|actor|actress|singer|player|footballer|cricketer|tower|bridge|mosque|temple|church|palace|garden|park|lake|river|sea|ocean|sky|moon|sun|star|planet|rocket|train|plane|boat|ship|watch|phone|shoe|bag|bottle|product|logo|poster|banner|wallpaper|anime|cartoon|manga|sketch|painting|art)\b|মেয়ে|ছেলে|মানুষ|কুকুর|বিড়াল|গাড়ি|বাড়ি|ফুল|পাহাড়|নদী|সমুদ্র/.test(t);
  if (!nonVisual && visualSubject &&
      /^(please\s+)?(can you\s+|could you\s+)?(make|create|generate|draw|design|render|paint|show me|give me)\b/.test(t)) return true;
  if (!nonVisual && visualSubject && /\b(show me|give me)\s+(a|an|the|some)\b/.test(t)) return true;
  // "generate/draw that/it/eta" with no image noun — context supplies it.
  if (/\b(generate|draw|render|paint)\b[^.?!]{0,24}\b(that|this|it|eta|etar|otar|oita)\b/.test(t)) return true;
  if (/(eta|etar|otar|oita)\b[^.?!]{0,24}\b(banaw|banao|baniye|daw|dao)\b/.test(t)) return true;
  return false;
}

/** Video generation is locked until a working provider is available.
 *  Flip to false to re-enable the existing generateVideo flow. */
const VIDEO_COMING_SOON = true;

/** Video-generation intent: "video banao", "make a video of a dog",
 *  "ভিডিও বানিয়ে দাও". Excludes how/what/code questions about video. */
function isVideoGenerationRequest(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || t.length > 500) return false;
  if (/\b(code|tutorial|how to|how do|what is|why|explain|edit|trim|compress|download)\b|কোড|কীভাবে|কেন/.test(t)
      && !/\b(can you|could you|please)\b/.test(t)) return false;
  const noun = /\b(video|clip|animation|reel|movie|film)\b|ভিডিও|ক্লিপ|অ্যানিমেশন/.test(t);
  const verb = /\b(generate|create|make|animate|render|show me|give me|banaw|banao|baniye|banaiya|daw|dao)\b|বানাও|বানিয়ে|তৈরি কর|দাও/.test(t);
  return noun && verb;
}

/** Short follow-up answer ("Casual", "red", "studio") after the
 *  assistant offered/asked about generating an image. */
function isImageFollowUp(text: string, history: Msg[]): boolean {
  const t = text.trim();
  if (!t || t.length > 60 || t.split(/\s+/).length > 6) return false;
  if (/\?/.test(t)) return false;
  const lastAssistant = [...history].reverse().find((m) => m.role === "assistant");
  if (!lastAssistant) return false;
  const a = lastAssistant.content.toLowerCase();
  const offered = /(generate|create|make|draw)[^.]{0,40}(image|picture|photo|it for you)|image of|how would you like (her|him|it|them) to look|style\/vibe|let me know your preference/.test(a);
  return offered;
}

/** Never let a text-only reply claim an image was delivered. */
function stripImageClaim(reply: string): string {
  if (!/here is your (edited |resized )?image/i.test(reply)) return reply;
  const cleaned = reply
    .replace(/here is your (edited |resized )?image[^.\n]*[.!🎨]*/gi, "")
    .replace(/\n{3,}/g, "\n\n").trim();
  return cleaned || "I could not create that image just now. Please describe it again and I will generate it for you.";
}

/** Prompt for a referential request ("image of that"): visualize
 *  the concept/analogy from the recent conversation. */
function imagePromptFromContext(typed: string, history: Msg[]): string {
  if (isImageFollowUp(typed, history)) {
    const prevUser = [...history].reverse().find((m) => m.role === "user")?.content.replace(/^🎨 Create an image:\s*/, "") || "";
    return `Create an image: ${prevUser}. Chosen style/preference: ${typed}.`.slice(0, 500);
  }
  const referential = /\b(that|this|it|eta|etar|otar|oita|same)\b|এটা|এটার|ওটা|ওটার/i.test(typed);
  if (!referential || history.length === 0) return typed;
  const recent = history.slice(-4)
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content.replace(/^<!--menova-weather:.*-->\s*\n?/, "").slice(0, 500)}`)
    .join("\n");
  return `Create a clear visual illustration/diagram of the concept explained in this conversation (visualize the main idea or analogy, with simple labels if helpful):\n${recent}\nUser request: ${typed}`;
}

type LoadingKind = "image" | "edit" | "text" | "video" | "memory";
interface LoadingState { label: string; kind: LoadingKind; startedAt: number }

/** Contextual loading label from the request itself. */
function loadingLabelFor(text: string, hasImage: boolean): string {
  const t = text.toLowerCase();
  if (hasImage) return "Looking at your image";
  if (/\b(fix|debug|error|bug|not working|broken)\b|ঠিক কর|ভুল/.test(t) && /code|function|script|html|css|javascript|python|error|bug|কোড/.test(t)) return "Fixing code";
  if (/\b(code|function|script|html|css|javascript|typescript|python|react|next\.js|api|algorithm|program)\b|কোড/.test(t)) return "Writing code";
  if (/\b(solve|math|integral|derivative|equation|calculate|algebra|geometry|trigonometry|probability)\b|গণিত|সমীকরণ|সমাধান|যোগ|বিয়োগ|গুণ|ভাগ/.test(t) || /[0-9]+\s*[+\-*/^=]\s*[0-9]+/.test(t)) return "Solving";
  if (/\b(write|essay|caption|letter|email|post|story|poem|translate|translation|rewrite|summar)/.test(t) || /লিখ|অনুবাদ|ক্যাপশন/.test(t)) return "Writing";
  if (/\b(search|latest|current|today|news|price|who is|when|where)\b|খবর|দাম|কে|কখন/.test(t)) return "Thinking";
  return "Thinking";
}

/* ---------- main component ---------- */

export default function MenovaAI() {
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatsOwner, setChatsOwner] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState<LoadingState | null>(null);
  const [progress, setProgress] = useState(0);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [quota, setQuota] = useState<Quota | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [user, setUser] = useState<AiUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [limitOpen, setLimitOpen] = useState(false);
  const bot = useBotCheck(authMode === "signup");
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [attachError, setAttachError] = useState("");
  const [imageMode, setImageMode] = useState(false);
  const [videoMode, setVideoMode] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [librarySearch, setLibrarySearch] = useState("");
  const [editorSrc, setEditorSrc] = useState<{ src: string; version: number } | null>(null);
  const [showBefore, setShowBefore] = useState<Record<string, boolean>>({});
  const [sharedMsg, setSharedMsg] = useState("");
  const [copiedMsg, setCopiedMsg] = useState<number | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const limitShownRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const userIdRef = useRef<string | null>(null);
  const chatsOwnerRef = useRef<string | null>(null);
  // Image ids already written to IndexedDB this session, so persist()
  // does not re-compress/re-save every image on every message.
  const savedImageIdsRef = useRef<Set<string>>(new Set());

  // Never render another account's chats, even for one frame during an
  // account switch: history is visible only when its owner matches.
  const visibleChats = authChecked && user && chatsOwner === user.id ? chats : [];
  const visibleLibrary = authChecked && user && chatsOwner === user.id ? library : [];
  const active = visibleChats.find((c) => c.id === activeId) || null;
  const messages = active?.messages || [];
  const quotaOut = false;
  const firstName = user
    ? (user.name || "").trim().split(/\s+/)[0].replace(/[^A-Za-zÀ-ÖØ-öø-ÿ'-]/g, "")
    : "";
  const greeting = now
    ? timeGreeting(now, firstName ? firstName.charAt(0).toUpperCase() + firstName.slice(1) : undefined)
    : null;

  const clearPrivateState = useCallback(() => {
    chatsOwnerRef.current = null;
    savedImageIdsRef.current = new Set();
    setChatsOwner(null);
    setChats([]);
    setActiveId(null);
    setLibrary([]);
    setLibraryOpen(false);
    setLibrarySearch("");
    setAttachment(null);
    setAttachError("");
    setInput("");
    setStreaming(null);
    setLoading(null);
    setProgress(0);
    setImageMode(false);
    setPlusOpen(false);
    setSidebarOpen(false);
    setEditorSrc(null);
  }, []);

  useEffect(() => {
    // Chats/library are loaded per-user in the effect below, once auth
    // is known — guests never see a previous user's history.
    fetch("/api/ai/quota")
      .then((r) => r.json())
      .then((q) => setQuota(q as Quota))
      .catch(() => {});
    if (new URLSearchParams(window.location.search).get("limit") === "1") setLimitOpen(true);
    const authParam = new URLSearchParams(window.location.search).get("auth");
    if (authParam === "login" || authParam === "signup") setAuthMode(authParam);
    const sb = getBrowserSupabase();
    if (!sb) { setAuthChecked(true); return; }
    try { localStorage.removeItem(LEGACY_STORE_KEY); localStorage.removeItem(LEGACY_LIBRARY_KEY); } catch { /* ignore */ }
    let authEventSeen = false;
    const apply = (u: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null) => {
      const nextId = u?.id ?? null;
      if (userIdRef.current !== nextId) {
        // Account changed (login/logout/switch): wipe the previous
        // account's view synchronously, before the new user renders.
        clearPrivateState();
        userIdRef.current = nextId;
      }
      if (!u) { setUser(null); return; }
      const meta = u.user_metadata || {};
      const name = String(meta.name || meta.full_name || "").trim();
      setUser({ id: u.id, email: u.email || "", name: name || (u.email || "").split("@")[0] });
    };
    sb.auth.getSession().then(({ data }) => {
      if (!authEventSeen) apply(data.session?.user ?? null);
      setAuthChecked(true);
    }).catch(() => setAuthChecked(true));
    const { data: sub } = sb.auth.onAuthStateChange((_e, session) => {
      authEventSeen = true;
      apply(session?.user ?? null);
      setAuthChecked(true);
    });
    return () => sub.subscription.unsubscribe();
  }, [clearPrivateState]);

  useEffect(() => {
    if (!authChecked) return;
    userIdRef.current = user?.id ?? null;
    if (!user) { clearPrivateState(); return; }
    const uid = user.id;
    const load = <T,>(key: string, valid: (v: T) => boolean): T[] => {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as T[];
        return Array.isArray(parsed) ? parsed.filter(valid) : [];
      } catch { return []; }
    };
    if (userIdRef.current !== uid) return; // stale effect after switch
    const loadedChats = load<Chat>(storeKeyFor(uid), (c) => Boolean(c && c.id && Array.isArray(c.messages)));
    setChats(loadedChats);
    setLibrary(load<LibraryItem>(libraryKeyFor(uid), (i) => Boolean(i && i.id && i.name)));
    chatsOwnerRef.current = uid;
    setChatsOwner(uid);
    setActiveId(null);
    // Restore generated/edited/attached images from IndexedDB (chat
    // records hold only imageId references). Guarded by uid so a
    // late-resolving load can never paint another account's images.
    const imageIds = loadedChats.flatMap((c) =>
      c.messages.flatMap((m) => [m.imageId, m.originalImageId]).filter((id): id is string => Boolean(id)),
    );
    if (imageIds.length > 0) {
      loadChatImages(uid, imageIds).then((found) => {
        if (found.size === 0) return;
        if (userIdRef.current !== uid || chatsOwnerRef.current !== uid) return;
        found.forEach((_src, id) => savedImageIdsRef.current.add(id));
        setChats((prev) =>
          prev.map((c) => ({
            ...c,
            messages: c.messages.map((m) => ({
              ...m,
              ...(m.imageId && !m.image && found.has(m.imageId) ? { image: found.get(m.imageId) } : {}),
              ...(m.originalImageId && !m.originalImage && found.has(m.originalImageId)
                ? { originalImage: found.get(m.originalImageId) } : {}),
            })),
          })),
        );
      }).catch(() => { /* images stay as text-only history */ });
    }
  }, [authChecked, user?.id, clearPrivateState]);

  // Local clock for the greeting; refresh each minute so it flips on time.
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (quotaOut && !limitShownRef.current) { limitShownRef.current = true; setLimitOpen(true); }
    if (!quotaOut) limitShownRef.current = false;
  }, [quotaOut]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "u") {
        e.preventDefault();
        if (user && !quotaOut) fileRef.current?.click();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [user, quotaOut]);

  const persist = useCallback((next: Chat[]) => {
    const uid = user?.id;
    if (!uid) return; // guests have no history to save
    // Give every image a stable id so it can be restored after the
    // app is reopened. The image data itself goes to IndexedDB
    // (compressed, per-account); localStorage keeps only the id.
    const withIds = next.map((c) => ({
      ...c,
      messages: c.messages.map((m) => ({
        ...m,
        ...(m.image && !m.imageId
          ? { imageId: `img${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}` } : {}),
        ...(m.originalImage && !m.originalImageId
          ? { originalImageId: `img${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}` } : {}),
      })),
    }));
    // Only update the visible list if this user still owns the view
    // (an in-flight reply must not reappear after logout/switch).
    if (userIdRef.current === uid && chatsOwnerRef.current === uid) setChats(withIds);
    const kept = withIds.slice(0, 50);
    try {
      const slim = kept.map((c) => ({ ...c, messages: c.messages.map(({ image: _img, originalImage: _orig, video: _vid, ...m }) => m) }));
      localStorage.setItem(storeKeyFor(uid), JSON.stringify(slim));
    } catch {
      // Quota: keep fewer chats rather than losing the newest history.
      try {
        const slim = kept.slice(0, 20).map((c) => ({ ...c, messages: c.messages.map(({ image: _img, originalImage: _orig, video: _vid, ...m }) => m) }));
        localStorage.setItem(storeKeyFor(uid), JSON.stringify(slim));
      } catch { /* ignore */ }
    }
    // Save any not-yet-saved images, then prune ones no kept chat
    // references (deleted chats, trimmed history) — quota-safe.
    const toSave: { id: string; src: string }[] = [];
    const referenced = new Set<string>();
    for (const c of kept) {
      for (const m of c.messages) {
        for (const [id, src] of [[m.imageId, m.image], [m.originalImageId, m.originalImage]] as const) {
          if (!id) continue;
          referenced.add(id);
          if (src && !savedImageIdsRef.current.has(id)) {
            savedImageIdsRef.current.add(id);
            toSave.push({ id, src });
          }
        }
      }
    }
    saveChatImages(uid, toSave)
      .then(() => pruneChatImages(uid, referenced))
      .catch(() => { /* storage unavailable — chat text still saved */ });
  }, [user?.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, streaming, busy]);

  // Estimated progress: eases toward ~90% and slows right down there,
  // so it never claims done early; completion sets it to 100%.
  useEffect(() => {
    if (!loading) return;
    const expectedMs = loading.kind === "text" ? 18000 : loading.kind === "video" ? 150000 : 38000;
    const tick = () => {
      const elapsed = Date.now() - loading.startedAt;
      const pct = Math.min(92, Math.round(92 * (1 - Math.exp(-elapsed / (expectedMs / 2.2)))));
      setProgress((prev) => Math.max(prev, Math.max(3, pct)));
    };
    tick();
    const t = setInterval(tick, 240);
    return () => clearInterval(t);
  }, [loading]);

  function newChat() {
    setActiveId(null);
    setInput("");
    setSidebarOpen(false);
    taRef.current?.focus();
  }

  // Feedback learning: thumbs up/down teaches Menova AI (adjusts
  // learned-fact confidence server-side; corrections typed in chat
  // are stored unverified until a trusted source confirms them).
  async function sendFeedback(index: number, rating: 1 | -1) {
    const msg = messages[index];
    if (!msg || msg.role !== "assistant" || msg.feedback || !activeId) return;
    const prompt = [...messages.slice(0, index)].reverse().find((m) => m.role === "user")?.content || "";
    persist(visibleChats.map((c) => c.id === activeId
      ? { ...c, messages: c.messages.map((m, i) => (i === index ? { ...m, feedback: rating } : m)) }
      : c));
    try {
      const sb = getBrowserSupabase();
      const { data } = sb ? await sb.auth.getSession().catch(() => ({ data: { session: null } })) : { data: { session: null } };
      await fetch("/api/ai/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(data.session?.access_token ? { Authorization: `Bearer ${data.session.access_token}` } : {}) },
        body: JSON.stringify({ rating, prompt: prompt.slice(0, 500), reply: msg.content.slice(0, 1000) }),
      });
    } catch { /* feedback is best-effort */ }
  }

  async function copyMessage(index: number, content: string) {
    const text = content.replace(/^<!--menova-weather:.*-->\s*\n?/, "").trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch { /* clipboard unavailable */ }
      ta.remove();
    }
    setCopiedMsg(index);
    window.setTimeout(() => setCopiedMsg((v) => (v === index ? null : v)), 1800);
  }

  function deleteChat(id: string) {
    persist(visibleChats.filter((c) => c.id !== id));
    if (activeId === id) setActiveId(null);
  }

  function openAuth(mode: AuthMode) {
    setAuthMode(mode); setAuthError(""); setAuthNotice(""); setSidebarOpen(false);
  }
  function requireLogin(): boolean {
    if (user) return false;
    openAuth("login");
    return true;
  }
  async function submitAuth(e: React.FormEvent) {
    e.preventDefault();
    if (!authMode) return;
    setAuthError(""); setAuthNotice("");
    if (authMode === "signup") {
      if (isDisposableEmail(authEmail)) { setAuthError(DISPOSABLE_EMAIL_ERROR); return; }
      const botError = bot.validate();
      if (botError) { setAuthError(botError); return; }
    }
    const sb = getBrowserSupabase();
    if (!sb) { setAuthError("Login is not set up yet. Please contact Menova support."); return; }
    setAuthBusy(true);
    try {
      if (authMode === "login") {
        const { error } = await sb.auth.signInWithPassword({ email: authEmail.trim(), password: authPassword });
        if (error) throw error;
        setAuthMode(null); setAuthPassword("");
        taRef.current?.focus();
      } else {
        const { data, error } = await sb.auth.signUp({
          email: authEmail.trim(), password: authPassword,
          options: { data: { name: authName.trim() }, emailRedirectTo: `${window.location.origin}/ai` },
        });
        if (error) throw error;
        if (data.session) { setAuthMode(null); setAuthPassword(""); taRef.current?.focus(); }
        else setAuthNotice("Account created! Please check your email and click the confirmation link, then log in.");
      }
    } catch (err) {
      setAuthError(friendlyAuthError(err instanceof Error ? err.message : "Something went wrong."));
    } finally { setAuthBusy(false); }
  }
  // Deletion workflow (sidebar): confirm -> server verifies auth,
  // deletes memory/feedback/events, excludes training, audits, and
  // verifies counts zero -> only then clear this device's cache and
  // show the success message.
  // Actually wipe this device's cache for the account, VERIFY it
  // is absent, then report the real confirmation to the server
  // (the audit step stays unconfirmed until this succeeds).
  // Returns true only when local storage keys are gone, no
  // IndexedDB images remain, and the server recorded it.
  async function wipeLocalCacheAndConfirm(uid: string, accessToken: string | undefined, auditId: string | null | undefined): Promise<boolean> {
    let localStorageCleared = false;
    try {
      localStorage.removeItem(storeKeyFor(uid));
      localStorage.removeItem(libraryKeyFor(uid));
      localStorageCleared = localStorage.getItem(storeKeyFor(uid)) === null
        && localStorage.getItem(libraryKeyFor(uid)) === null;
    } catch { localStorageCleared = false; }
    const imagesRemaining = await deleteAllChatImages(uid).catch(() => -1);
    savedImageIdsRef.current = new Set();
    setLibrary([]);
    setLibraryOpen(false);
    setAttachment(null);
    if (!localStorageCleared || imagesRemaining !== 0 || !auditId || !accessToken) return false;
    try {
      const res = await fetch("/api/ai/delete-data/confirm-cache", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ auditId, localStorageCleared, imagesRemaining }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
      return res.ok && data.ok === true;
    } catch { return false; }
  }
  async function deleteMyData() {
    if (!user || busy) return;
    if (!window.confirm("Delete all your Menova AI data? This permanently deletes your memories, feedback/training records, usage events, and this device's chats, library and images. Your Menova account itself will not be deleted.")) return;
    setBusy(true);
    setLoading({ label: "Deleting your data", kind: "text", startedAt: Date.now() });
    try {
      const sb = getBrowserSupabase();
      const { data: sessionData } = sb
        ? await sb.auth.getSession().catch(() => ({ data: { session: null } }))
        : { data: { session: null } };
      const res = await fetch("/api/ai/delete-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(sessionData.session?.access_token ? { Authorization: `Bearer ${sessionData.session.access_token}` } : {}),
        },
        body: JSON.stringify({ scope: "all", confirm: true }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; verified?: boolean; clientClear?: boolean; auditId?: string | null; reply?: string };
      if (data.ok && data.verified && data.clientClear) {
        const uid = user.id;
        const cacheConfirmed = await wipeLocalCacheAndConfirm(uid, sessionData.session?.access_token, data.auditId);
        setSidebarOpen(false);
        if (!cacheConfirmed) {
          window.alert("Your server data was deleted and verified, but this device's local cache could not be confirmed cleared. Please clear site data for this site in your browser settings.");
        }
        const freshId = `c${Date.now().toString(36)}`;
        setActiveId(freshId);
        persist([{
          id: freshId, title: "Data deletion",
          messages: [{ role: "assistant", content: data.reply || "Done ✅ Your Menova AI data has been deleted and verified." }],
          updatedAt: Date.now(),
        }]);
      } else {
        window.alert(data.reply || "Sorry, the deletion could not be verified, so it was not confirmed. Please try again.");
      }
    } catch {
      window.alert("Sorry, there was a connection problem. Your data was not confirmed deleted. Please try again.");
    } finally {
      setBusy(false);
      setLoading(null);
    }
  }
  async function logout() {
    userIdRef.current = null;
    clearPrivateState();
    setUser(null);
    const sb = getBrowserSupabase();
    await sb?.auth.signOut().catch(() => {});
  }

  function saveToLibrary(att: Attachment) {
    const uid = user?.id;
    if (!uid) return;
    setLibrary((prev) => {
      const item: LibraryItem = { ...att, id: `lib${Date.now().toString(36)}`, addedAt: Date.now() };
      const next = [item, ...prev.filter((i) => i.name !== att.name)].slice(0, 24);
      try { localStorage.setItem(libraryKeyFor(uid), JSON.stringify(next)); } catch { /* storage full — keep in memory */ }
      return userIdRef.current === uid && chatsOwnerRef.current === uid ? next : prev;
    });
  }
  function deleteFromLibrary(id: string) {
    const uid = user?.id;
    if (!uid) return;
    setLibrary((prev) => {
      const next = prev.filter((i) => i.id !== id);
      try { localStorage.setItem(libraryKeyFor(uid), JSON.stringify(next)); } catch { /* ignore */ }
      return userIdRef.current === uid && chatsOwnerRef.current === uid ? next : prev;
    });
  }
  async function shrinkImage(dataUrl: string): Promise<string> {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = dataUrl;
      });
      const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return dataUrl;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.82);
    } catch {
      return dataUrl;
    }
  }

  /** Crop the bottom ~7.5% strip (provider watermark) from a generated
   *  image. Used when the server could not crop (direct-URL fallback);
   *  the result is a data URL so display and download are both clean. */
  async function cropGeneratedImage(src: string): Promise<string | null> {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        if (!src.startsWith("data:")) i.crossOrigin = "anonymous";
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = src;
      });
      // Reject the upstream branded "Busy right now" placeholder card
      // (HTTP 200 image): cream bands top + lower quarter. Never show it.
      try {
        const probe = document.createElement("canvas");
        probe.width = 96; probe.height = 96;
        const pctx = probe.getContext("2d", { willReadFrequently: true });
        if (pctx) {
          pctx.drawImage(img, 0, 0, 96, 96);
          const px = pctx.getImageData(0, 0, 96, 96).data;
          const rowFrac = (y: number) => {
            let hit = 0;
            for (let x = 0; x < 96; x++) {
              const i = (y * 96 + x) * 4;
              if (px[i] > 242 && px[i + 1] > 232 && px[i + 1] < 253 && px[i + 2] > 205 && px[i + 2] < 245 && px[i] - px[i + 2] > 10) hit++;
            }
            return hit / 96;
          };
          const hasBand = (y0: number, y1: number) => {
            let run = 0;
            for (let y = y0; y < y1; y++) { run = rowFrac(y) > 0.75 ? run + 1 : 0; if (run >= 4) return true; }
            return false;
          };
          if (hasBand(0, 16) && hasBand(64, 96)) return null;
        }
      } catch { /* probe failed — fall through to normal crop */ }
      const croppedHeight = Math.max(1, Math.floor(img.naturalHeight * 0.925));
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = croppedHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, img.naturalWidth, croppedHeight, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.9);
    } catch {
      return null; // load failed (e.g. upstream free-limit) — caller retries
    }
  }

  async function onFileChosen(file: File | undefined, fromCamera = false) {
    setAttachError("");
    if (!file) return;
    // Camera captures arrive as JPEG on most phones but can be HEIC/PNG
    // elsewhere; accept any image type and let shrinkImage normalise it
    // to a 1024px JPEG, so the same edit/recognise flow handles it.
    const isImage = file.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name);
    const isText = !isImage && (/\.(txt|md)$/i.test(file.name) || file.type === "text/plain" || file.type === "text/markdown");
    if (!isImage && !isText) { setAttachError("Only images and .txt / .md files are supported."); return; }
    // Phone camera photos are routinely over 4 MB; they are shrunk
    // before sending, so only reject truly huge files.
    if (isImage && file.size > 25 * 1024 * 1024) { setAttachError("Image is too large. Please choose an image under 25 MB."); return; }
    const displayName = fromCamera && (!file.name || /^image\.\w+$/i.test(file.name))
      ? `Camera photo ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.jpg`
      : file.name;
    if (isText && file.size > 512 * 1024) { setAttachError("Text file is too large. Please choose a file under 512 KB."); return; }
    try {
      if (isImage) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(new Error("read failed"));
          r.readAsDataURL(file);
        });
        const shrunk = await shrinkImage(dataUrl);
        setAttachment({ kind: "image", name: displayName, dataUrl: shrunk });
        saveToLibrary({ kind: "image", name: displayName, dataUrl: shrunk });
      } else {
        const text = await file.text();
        setAttachment({ kind: "text", name: displayName, text: text.slice(0, 12000) });
        saveToLibrary({ kind: "text", name: displayName, text: text.slice(0, 12000) });
      }
      taRef.current?.focus();
    } catch {
      setAttachError("Could not read that file. Please try another one.");
    }
  }

  async function shareImage() {
    try {
      if (navigator.share) { await navigator.share({ title: "Menova AI", url: window.location.href }); return; }
      await navigator.clipboard?.writeText(window.location.href);
      setSharedMsg("Link copied ✓");
      setTimeout(() => setSharedMsg(""), 2000);
    } catch { /* cancelled */ }
  }

  async function generateImage(prompt: string, editImage?: string, displayText?: string,
    opts?: { mask?: string; maskKind?: "erase" | "markup" | "mixed"; sourceVersion?: number }) {
    const userMsg: Msg = { role: "user", content: editImage ? `🎨 Edit image: ${displayText ?? prompt}` : `🎨 Create an image: ${displayText ?? prompt}`, ...(editImage ? { image: editImage } : {}) };
    let chatId = activeId;
    let baseChats = visibleChats;
    if (!chatId) {
      chatId = `c${Date.now().toString(36)}`;
      baseChats = [{ id: chatId, title: `Image: ${prompt.slice(0, 40)}`, messages: [userMsg], updatedAt: Date.now() }, ...visibleChats];
      setActiveId(chatId);
    } else {
      baseChats = visibleChats.map((c) => (c.id === chatId ? { ...c, messages: [...c.messages, userMsg], updatedAt: Date.now() } : c));
    }
    persist(baseChats);
    setBusy(true);
    setProgress(3);
    setLoading({ label: editImage ? "Editing image" : "Creating image", kind: editImage ? "edit" : "image", startedAt: Date.now() });
    let assistant: Msg = { role: "assistant", content: "Sorry, I could not create that image right now. Please try again in a little while." };
    try {
      const sb = getBrowserSupabase();
      const { data: sessionData } = sb
        ? await sb.auth.getSession().catch(() => ({ data: { session: null } }))
        : { data: { session: null } };
      const accessToken = sessionData.session?.access_token;
      const res = await fetch("/api/ai/image", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
        body: JSON.stringify({ prompt, ...(editImage ? { image: editImage } : {}),
          ...(opts?.mask ? { mask: opts.mask, maskKind: opts.maskKind } : {}) }),
      });
      const data = (await res.json().catch(() => ({}))) as { image?: string; fallbackUrls?: string[]; cropped?: boolean; aspect?: { label: string; ratio: number; width: number; height: number } | null; reply?: string; quota?: Quota; error?: string; meta?: { editIntent?: string; maskApplied?: boolean } };
      const versioned = (image: string): Msg => ({
        role: "assistant",
        content: editImage ? "Here is your edited image 🎨" : "Here is your image 🎨",
        image,
        imageVersion: editImage ? (opts?.sourceVersion ?? 1) + 1 : 1,
        ...(editImage ? { originalImage: editImage, editInstruction: displayText ?? prompt } : {}),
      });
      if (data.quota) setQuota(data.quota);
      if (res.status === 401 || data.error === "login_required") {
        setBusy(false); setLoading(null); setUser(null); persist(visibleChats); setActiveId(activeId); openAuth("login"); return;
      }
      if (data.image && data.cropped) {
        assistant = versioned(data.image);
      } else if (data.image) {
        // Direct-URL fallback: validate each URL actually loads (upstream
        // free limit returns an error body, not an image), waiting between
        // tries so the per-network limit window can pass.
        const urls = [data.image, ...(data.fallbackUrls ?? [])];
        let cleanImage: string | null = null;
        for (let i = 0; i < urls.length && !cleanImage; i++) {
          if (i > 0) await new Promise((r) => setTimeout(r, 12000));
          cleanImage = await cropGeneratedImage(urls[i]);
        }
        // Watermark-strip crop shifts the ratio (1280x720 -> 1280x666);
        // cover-crop back to the exact requested aspect (e.g. 16:9).
        if (cleanImage && data.aspect?.ratio) {
          try { cleanImage = (await fitImageAspectClient(cleanImage, data.aspect.ratio, Math.max(data.aspect.width, data.aspect.height))).image; } catch { /* keep cropped image */ }
        }
        if (cleanImage) assistant = versioned(cleanImage);
        else if (data.reply) assistant = { role: "assistant", content: data.reply };
      } else if (data.reply) {
        assistant = { role: "assistant", content: data.reply };
      }
    } catch {
      /* keep fallback message */
    }
    setProgress(100);
    await new Promise((r) => setTimeout(r, 500));
    setBusy(false);
    setLoading(null);
    persist(baseChats.map((c) => (c.id === chatId ? { ...c, messages: [...c.messages, assistant], updatedAt: Date.now() } : c)));
  }

  async function generateVideo(prompt: string, displayText?: string) {
    const userMsg: Msg = { role: "user", content: `🎬 Create a video: ${displayText ?? prompt}` };
    let chatId = activeId;
    let baseChats = visibleChats;
    if (!chatId) {
      chatId = `c${Date.now().toString(36)}`;
      baseChats = [{ id: chatId, title: `Video: ${prompt.slice(0, 40)}`, messages: [userMsg], updatedAt: Date.now() }, ...visibleChats];
      setActiveId(chatId);
    } else {
      baseChats = visibleChats.map((c) => (c.id === chatId ? { ...c, messages: [...c.messages, userMsg], updatedAt: Date.now() } : c));
    }
    persist(baseChats);
    setBusy(true);
    setProgress(3);
    setLoading({ label: "Creating video", kind: "video", startedAt: Date.now() });
    let assistant: Msg = { role: "assistant", content: "Sorry, I could not create that video right now. Please try again in a little while." };
    try {
      const sb = getBrowserSupabase();
      const { data: sessionData } = sb
        ? await sb.auth.getSession().catch(() => ({ data: { session: null } }))
        : { data: { session: null } };
      const accessToken = sessionData.session?.access_token;
      const headers = { "Content-Type": "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) };
      const res = await fetch("/api/ai/video", { method: "POST", headers, body: JSON.stringify({ prompt }) });
      const data = (await res.json().catch(() => ({}))) as { job?: string; reply?: string; error?: string };
      if (res.status === 401 || data.error === "login_required") {
        setBusy(false); setLoading(null); setUser(null); persist(visibleChats); setActiveId(activeId); openAuth("login"); return;
      }
      if (data.job) {
        const deadline = Date.now() + 5 * 60 * 1000;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 5000));
          const pr = await fetch(`/api/ai/video?job=${encodeURIComponent(data.job)}`, { headers }).catch(() => null);
          if (!pr) continue;
          const pd = (await pr.json().catch(() => ({}))) as { status?: string; video?: string; reply?: string };
          if (pd.status === "done" && pd.video) { assistant = { role: "assistant", content: "Here is your video 🎬", video: pd.video }; break; }
          if (pd.status === "error") { assistant = { role: "assistant", content: pd.reply || assistant.content }; break; }
        }
        if (!assistant.video && assistant.content.startsWith("Sorry, I could not")) {
          assistant = { role: "assistant", content: "The video is taking too long and timed out. Please try again with a simpler scene." };
        }
      } else if (data.reply) {
        assistant = { role: "assistant", content: data.reply };
      }
    } catch { /* keep fallback */ }
    setProgress(100);
    await new Promise((r) => setTimeout(r, 500));
    setBusy(false);
    setLoading(null);
    persist(baseChats.map((c) => (c.id === chatId ? { ...c, messages: [...c.messages, assistant], updatedAt: Date.now() } : c)));
  }

  async function send(textRaw?: string) {
    const typed = (textRaw ?? input).trim();
    if (quotaOut) { setLimitOpen(true); return; }
    if (requireLogin()) return;
    const att = textRaw === undefined ? attachment : null;
    if ((!typed && !att) || busy) return;
    // Attached image + instruction = edit in English, Bangla or
    // Banglish ("ছেঁড়া শার্ট বানাও" must route like "make his shirt
    // torn"); only questions/writing tasks stay in text chat.
    const editIntent = att?.kind === "image" && isAttachedImageEditRequest(typed);
    const historyMsgs = (visibleChats.find((c) => c.id === activeId)?.messages || [])
      .map(({ image: _img, imageId: _iid, originalImage: _oimg, originalImageId: _oiid, imageVersion: _iv, editInstruction: _ei, video: _vid, ...m }) => m);
    // Pure aspect/size request ("16:9", "resize to 9:16",
    // "ছবিটা 16:9 করো") on an attached image — or the last image in
    // this chat — goes to the AI edit engine as an outpaint to the
    // exact size, scene filling the frame. No blurred border /
    // letterbox / plain crop (user correction 2026-12-22).
    const resizeReq = textRaw === undefined && typed ? parseResizeRequest(typed) : null;
    if (resizeReq) {
      const lastImage = [...(visibleChats.find((c) => c.id === activeId)?.messages || [])]
        .reverse().find((m) => m.image)?.image;
      const src = att?.kind === "image" && att.dataUrl ? att.dataUrl : lastImage;
      if (src) {
        setInput("");
        setImageMode(false);
        setVideoMode(false);
        setAttachment(null);
        await generateImage(outpaintInstruction(resizeReq, typed), src, typed);
        return;
      }
    }
    if (textRaw === undefined && typed && att?.kind !== "image" && (videoMode || isVideoGenerationRequest(typed))) {
      setInput("");
      setVideoMode(false);
      setAttachment(null);
      if (!VIDEO_COMING_SOON) {
        await generateVideo(typed, typed);
        return;
      }
      const userMsg: Msg = { role: "user", content: typed };
      const bangla = /[\u0980-\u09FF]/.test(typed) || /\b(banao|banaw|baniye|daw|dao)\b/i.test(typed);
      const assistant: Msg = {
        role: "assistant",
        content: bangla
          ? "ভিডিও জেনারেশন শীঘ্রই আসছে 🎬 এখনো চালু হয়নি — আপাতত আমি ছবি বানিয়ে দিতে পারি, চাইলে বলো!"
          : "Video generation is coming soon 🎬 It's not live yet — meanwhile I can create an image for you instead, just ask!",
      };
      let chatId = activeId;
      let baseChats = visibleChats;
      if (!chatId) {
        chatId = `c${Date.now().toString(36)}`;
        baseChats = [{ id: chatId, title: typed.slice(0, 48), messages: [userMsg, assistant], updatedAt: Date.now() }, ...visibleChats];
        setActiveId(chatId);
      } else {
        baseChats = visibleChats.map((c) => (c.id === chatId ? { ...c, messages: [...c.messages, userMsg, assistant], updatedAt: Date.now() } : c));
      }
      persist(baseChats);
      return;
    }
    const imageIntent = Boolean(typed) && att?.kind !== "image" &&
      (isImageGenerationRequest(typed) || isImageFollowUp(typed, historyMsgs));
    if (textRaw === undefined && typed && ((imageMode) || imageIntent || (att?.kind === "image" && att.dataUrl && editIntent))) {
      setInput("");
      setImageMode(false);
      setAttachment(null);
      const prompt = att?.kind === "image" ? typed : imagePromptFromContext(typed, historyMsgs);
      await generateImage(prompt, att?.kind === "image" ? att.dataUrl : undefined, typed);
      return;
    }
    const text = typed || (att?.kind === "image" ? "Please describe this image." : "Please read this file and summarize it.");
    setInput("");
    setAttachment(null);
    setAttachError("");
    if (taRef.current) taRef.current.style.height = "auto";

    const userMsg: Msg = {
      role: "user",
      content: att ? `${text}\n[Attached: ${att.name}]` : text,
      ...(att?.kind === "image" && att.dataUrl ? { image: att.dataUrl } : {}),
    };
    let chatId = activeId;
    let baseChats = visibleChats;
    let history: Msg[] = [];
    if (!chatId) {
      chatId = `c${Date.now().toString(36)}`;
      const chat: Chat = {
        id: chatId,
        title: text.slice(0, 48),
        messages: [userMsg],
        updatedAt: Date.now(),
      };
      baseChats = [chat, ...visibleChats];
      setActiveId(chatId);
    } else {
      const cur = visibleChats.find((c) => c.id === chatId);
      history = (cur?.messages || []).map(({ image: _img, imageId: _iid, originalImage: _oimg, originalImageId: _oiid, imageVersion: _iv, editInstruction: _ei, video: _vid, memoryUpdated: _mu, feedback: _fb, sources: _src, ...m }) => ({ ...m, content: m.content.replace(/^<!--menova-weather:.*-->\s*\n?/, "") }));
      baseChats = visibleChats.map((c) =>
        c.id === chatId ? { ...c, messages: [...c.messages, userMsg], updatedAt: Date.now() } : c,
      );
    }
    persist(baseChats);
    setBusy(true);
    setProgress(3);
    setLoading({ label: loadingLabelFor(text, att?.kind === "image"), kind: "text", startedAt: Date.now() });
    setStreaming(null);

    let reply = "";
    let memorySavedCount = 0;
    let replySources: MsgSource[] = [];
    try {
      const sb = getBrowserSupabase();
      const { data: sessionData } = sb
        ? await sb.auth.getSession().catch(() => ({ data: { session: null } }))
        : { data: { session: null } };
      const accessToken = sessionData.session?.access_token;
      const payload = JSON.stringify({
        message: att?.kind === "text" ? `${text}\n\n--- Attached file: ${att.name} ---\n${att.text || ""}` : text,
        history,
        ...(att?.kind === "image" && att.dataUrl ? { image: att.dataUrl } : {}),
      });
      // Server already runs a bounded model fallback chain, so do
      // NOT auto-retry failures here (that stacked past the network
      // limit and looked stuck). Only retry our own rate limit.
      let res: Response | null = null;
      let data: { reply?: string; quota?: Quota; error?: string; memoryUpdated?: number; sources?: MsgSource[]; deletion?: { ok: boolean; verified: boolean; scope: string; clientClear: boolean; auditId?: string | null } } = {};
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          res = await fetch("/api/ai/chat", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
            body: payload,
            signal: AbortSignal.timeout(70000),
          });
          data = (await res.json().catch(() => ({}))) as typeof data;
        } catch (e) {
          console.error("[menova-ai] chat request failed", e);
          res = null;
          data = {};
        }
        const transient = data.error === "rate_limited";
        if (!transient || attempt === 1) break;
        await new Promise((r) => setTimeout(r, data.error === "rate_limited" ? 2200 : 1500));
      }
      if (!res) throw new Error("network");
      if (data.quota) setQuota(data.quota);
      memorySavedCount = data.memoryUpdated || 0;
      replySources = Array.isArray(data.sources) ? data.sources.slice(0, 6) : [];
      if (res.status === 401 || data.error === "login_required") {
        setBusy(false);
        setLoading(null);
        setUser(null);
        persist(visibleChats);
        setActiveId(activeId);
        openAuth("login");
        return;
      }
      reply = stripImageClaim(data.error === "rate_limited" ? "Please wait a few seconds, then send your message again." : data.reply || "Sorry, no reply was received. Please try again.");
      // Deletion workflow: server verified counts zero — now wipe
      // this device's cache for the account (chats, library,
      // IndexedDB images) before showing the success reply, so the
      // success message only appears after local clear too.
      if (data.deletion?.ok && data.deletion.verified && data.deletion.clientClear && data.deletion.scope === "all" && user) {
        const uid = user.id;
        const cacheConfirmed = await wipeLocalCacheAndConfirm(uid, accessToken, data.deletion.auditId);
        if (!cacheConfirmed) {
          reply = `${reply}\n\nNote: this device's local cache could not be confirmed cleared — please clear site data for this site in your browser settings.`;
        }
        const freshId = `c${Date.now().toString(36)}`;
        const fresh: Chat[] = [{
          id: freshId, title: "Data deletion",
          messages: [{ role: "assistant", content: reply }],
          updatedAt: Date.now(),
        }];
        setBusy(false);
        setLoading(null);
        setStreaming(null);
        setActiveId(freshId);
        persist(fresh);
        return;
      }
    } catch {
      reply = "Sorry, there was a connection problem. Please try again.";
    }
    const memorySaved = memorySavedCount > 0;
    setProgress(100);
    if (memorySaved) {
      // Replace the thinking animation with a Memory Updated badge
      // so the user can see the fact was actually saved.
      setLoading({ label: "Memory Updated", kind: "memory", startedAt: Date.now() });
      await new Promise((r) => setTimeout(r, 1600));
    }
    setBusy(false);
    setLoading(null);

    // Typewriter reveal so it feels like streaming. Structured
    // weather replies render as a card instantly (no raw marker).
    if (reply.startsWith("<!--menova-weather:")) {
      persist(
        baseChats.map((c) =>
          c.id === chatId
            ? { ...c, messages: [...c.messages, { role: "assistant" as const, content: reply, ...(memorySaved ? { memoryUpdated: true } : {}), ...(replySources.length ? { sources: replySources } : {}) }], updatedAt: Date.now() }
            : c,
        ),
      );
      return;
    }
    const words = reply.split(/(?<=\s)/);
    let shown = "";
    setStreaming("");
    for (let w = 0; w < words.length; w++) {
      shown += words[w];
      if (w % 3 === 2 || w === words.length - 1) {
        setStreaming(shown);
        await new Promise((r) => setTimeout(r, 14));
      }
    }
    setStreaming(null);
    persist(
      baseChats.map((c) =>
        c.id === chatId
          ? { ...c, messages: [...c.messages, { role: "assistant" as const, content: reply, ...(memorySaved ? { memoryUpdated: true } : {}), ...(replySources.length ? { sources: replySources } : {}) }], updatedAt: Date.now() }
          : c,
      ),
    );
  }

  const quotaPct = 100;

  return (
    <div className="maiWrap">
      {/* mobile backdrop */}
      {sidebarOpen && <button className="maiBackdrop" aria-label="Close sidebar" onClick={() => setSidebarOpen(false)} />}

      <aside className={`maiSide${sidebarOpen ? " open" : ""}`}>
        <div className="maiSideTop">
          <a href="/" className="maiBrand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/icon.webp" alt="Menova" width={34} height={34} />
            <span>Menova <b>AI</b></span>
          </a>
          <button type="button" className="maiIconBtn maiSideClose" aria-label="Close sidebar" onClick={() => setSidebarOpen(false)}>✕</button>
        </div>

        <button type="button" className="maiNewChat" onClick={newChat}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          New chat
        </button>

        {user && (
        <div className="maiHistory">
          <p className="maiHistoryLabel">Recent chats</p>
          {visibleChats.length === 0 && <p className="maiHistoryEmpty">No chats yet.<br />Ask your first question!</p>}
          {visibleChats.map((c) => (
            <div key={c.id} className={`maiHistItem${c.id === activeId ? " on" : ""}`}>
              <button
                type="button"
                className="maiHistTitle"
                onClick={() => { setActiveId(c.id); setSidebarOpen(false); }}
                title={c.title}
              >
                {c.title || "Untitled chat"}
              </button>
              <button type="button" className="maiHistDel" aria-label="Delete chat" onClick={() => deleteChat(c.id)}>✕</button>
            </div>
          ))}
        </div>
        )}

        <div className="maiQuota">
          <div className="maiQuotaRow">
            <span className="maiQuotaLabel">Public quota</span>
            <strong>Unlimited</strong>
          </div>
          <div className="maiQuotaBar" role="progressbar" aria-valuenow={quotaPct} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${quotaPct}%` }} className={quotaPct <= 10 ? "low" : ""} />
          </div>
          <p>
            {quotaOut
              ? "Today's public quota is used up — it resets at midnight."
              : "Free and unlimited for everyone."}
          </p>
        </div>

        <div className="maiSideAuth">
          {authChecked && !user && (
            <>
              <p>Log in to start chatting. Free and unlimited.</p>
              <div className="maiSideAuthBtns">
                <button type="button" className="maiBtnDark" onClick={() => openAuth("login")}>Log in</button>
                <button type="button" className="maiBtnLight" onClick={() => openAuth("signup")}>Sign up</button>
              </div>
            </>
          )}
          {user && (
            <div className="maiUserRow">
              <span className="maiUserAvatar" aria-hidden="true">{(user.name || user.email || "M").slice(0, 1).toUpperCase()}</span>
              <span className="maiUserMeta"><b>{user.name}</b><small>{user.email}</small></span>
              <button type="button" className="maiLogout" onClick={logout} title="Log out" aria-label="Log out">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" />
                </svg>
              </button>
            </div>
          )}
          {user && (
            <button type="button" className="maiBackHome" onClick={deleteMyData} disabled={busy} style={{ background: "none", border: "none", cursor: "pointer", textAlign: "left", padding: 0 }}>
              🗑 Delete my data
            </button>
          )}
          <a href="/" className="maiBackHome">← Menova website</a>
        </div>
      </aside>

      <main className="maiMain">
        <header className="maiTop">
          <button type="button" className="maiIconBtn maiBurger" aria-label="Open sidebar" onClick={() => setSidebarOpen(true)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <div className="maiModelWrap">
            <button type="button" className="maiModel" onClick={() => setModelOpen((v) => !v)} aria-haspopup="true" aria-expanded={modelOpen}>
              <span className="maiModelName">Menova AI</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {modelOpen && (
              <div className="maiModelMenu">
                <div className="maiModelItem on">
                  <b>Menova AI</b>
                  <small>Fast, free and unlimited</small>
                </div>
                <div className="maiModelItem disabled">
                  <b>Menova AI Pro</b>
                  <small>Coming soon</small>
                </div>
              </div>
            )}
          </div>
          <span className="maiQuotaPill" title="Free and unlimited">
            <span className="maiQuotaLabel">Public quota</span><b>Unlimited</b>
          </span>
          {authChecked && !user && (
            <span className="maiTopAuth">
              <button type="button" className="maiBtnDark" onClick={() => openAuth("login")}>Log in</button>
              <button type="button" className="maiBtnLight" onClick={() => openAuth("signup")}>Sign up</button>
            </span>
          )}
          <ThemeToggle />
        </header>

        <div className="maiScroll" ref={scrollRef}>
          {messages.length === 0 && !busy && streaming === null ? (
            <div className="maiEmpty">
              <h1 className="maiGreeting">
                <img src="/brand/icon.webp" alt="" width={38} height={38} className="maiGreetingLogo" aria-hidden="true" />
                <span>{greeting ?? " "}</span>
              </h1>
              <div className="maiSuggest">
                {SUGGESTIONS.map((s) => (
                  <button key={s.title} type="button" onClick={() => {
                    if ("image" in s && s.image) {
                      if (quotaOut) { setLimitOpen(true); return; }
                      if (requireLogin()) return;
                      setImageMode(true);
                      setInput("");
                      taRef.current?.focus();
                    } else send(`${s.title} — ${s.sub}`);
                  }}>
                    <span className="maiSuggestIcon">{s.icon}</span>
                    <span className="maiSuggestText"><b>{s.title}</b><small>{s.sub}</small></span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="maiThread">
              {messages.map((m, i) =>
                m.role === "user" ? (
                  <div key={i} className="maiRow user">
                    <div className="maiUserWrap">
                      <div className="maiBubble">
                        {m.image && /* eslint-disable-next-line @next/next/no-img-element */ <img src={m.image} alt="Attached image" className="maiBubbleImg" />}
                        {m.content}
                      </div>
                      {m.content.trim() && (
                        <span className="maiMsgActions user">
                          <button type="button" aria-label="Copy message" title="Copy" className={copiedMsg === i ? "copied" : ""} onClick={() => copyMessage(i, m.content)}>{copiedMsg === i ? "✓ Copied" : "⧉ Copy"}</button>
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div key={i} className="maiRow assistant">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/brand/icon.webp" alt="Menova AI" width={30} height={30} className="maiAvatar" />
                    <div className="maiAnswer">
                      {m.memoryUpdated && <span className="maiMemoryBadge" role="status">🧠 Memory Updated <b aria-hidden="true">✓</b></span>}
                      <Markdown text={m.content} />
                      {m.sources && m.sources.length > 0 && (
                        <div className="maiSources" aria-label="Sources">
                          <span className="maiSourcesLabel">🔎 Sources</span>
                          {m.sources.map((src, si) => (
                            <span className="maiSource" key={si}>
                              {src.url
                                ? <a href={src.url} target="_blank" rel="noreferrer">{src.title}</a>
                                : <span>{src.title}</span>}
                              <small>
                                {src.source}
                                {fmtSourceDate(src.publishedAt) ? ` · ${fmtSourceDate(src.publishedAt)}` : ""}
                                {` · retrieved ${fmtSourceDate(src.retrievedAt)}`}
                              </small>
                            </span>
                          ))}
                        </div>
                      )}
                      {m.content.trim() && (
                        <span className="maiFeedback">
                          <button type="button" aria-label="Copy message" title="Copy" className={`maiCopyBtn${copiedMsg === i ? " copied" : ""}`} onClick={() => copyMessage(i, m.content)}>{copiedMsg === i ? "✓ Copied" : "⧉ Copy"}</button>
                          {!m.image && !m.video && <>
                          <button type="button" aria-label="Good answer" title="Good answer — Menova AI learns from this" disabled={Boolean(m.feedback)} className={m.feedback === 1 ? "on" : ""} onClick={() => sendFeedback(i, 1)}>👍</button>
                          <button type="button" aria-label="Bad answer" title="Bad answer — then tell me the correction in chat" disabled={Boolean(m.feedback)} className={m.feedback === -1 ? "on" : ""} onClick={() => sendFeedback(i, -1)}>👎</button>
                          {m.feedback && <small>{m.feedback === 1 ? "Thanks! Noted ✓" : "Thanks — tell me the correction and I'll verify & learn ✓"}</small>}
                          </>}
                        </span>
                      )}
                      {m.image && (() => {
                        const beforeKey = `${activeId ?? "chat"}:${i}`;
                        const showingBefore = Boolean(m.originalImage && showBefore[beforeKey]);
                        const shownSrc = showingBefore ? m.originalImage! : m.image;
                        const shownVersion = showingBefore ? Math.max(1, (m.imageVersion ?? 2) - 1) : (m.imageVersion ?? 1);
                        return (
                        <>
                          <div className="maiGenWrap">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={shownSrc} alt={showingBefore ? "Original image before edit" : "Image created by Menova AI"} className="maiGenImg" />
                            <span className="maiGenVersion" title={m.editInstruction ? `Edit: ${m.editInstruction}` : undefined}>
                              {showingBefore ? "Before" : m.originalImage ? "After" : ""}{m.originalImage ? " · " : ""}v{shownVersion}
                            </span>
                            <button type="button" className="maiGenEdit" onClick={() => { if (!busy) setEditorSrc({ src: shownSrc, version: shownVersion }); }}>
                              ✏️ Edit
                            </button>
                            <span className="maiGenActions">
                              <a href={shownSrc} download="menova-ai-image.jpg" title="Download" aria-label="Download image">⬇</a>
                              <button type="button" title="Share" aria-label="Share image" onClick={shareImage}>↗</button>
                            </span>
                          </div>
                          {m.originalImage && (
                            <button type="button" className="maiBeforeAfter" aria-pressed={showingBefore}
                              onClick={() => setShowBefore((prev) => ({ ...prev, [beforeKey]: !prev[beforeKey] }))}>
                              {showingBefore ? "Show after (edited)" : "Show before (original)"}
                            </button>
                          )}
                          <a className="maiDownload" href={m.image} download="menova-ai-image.jpg">⬇ Download image</a>
                          {sharedMsg && <span className="maiSharedMsg" role="status">{sharedMsg}</span>}
                        </>
                        );
                      })()}
                      {m.video && (
                        <>
                          <video src={m.video} controls playsInline className="maiGenVideo" />
                          <a className="maiDownload" href={m.video} download="menova-ai-video.mp4">⬇ Download video</a>
                        </>
                      )}
                    </div>
                  </div>
                ),
              )}
              {busy && loading && (
                <div className="maiRow assistant">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/icon.webp" alt="" width={30} height={30} className="maiAvatar" />
                  {loading.kind === "memory" ? (
                    <div className="maiLoadingText" role="status" aria-label="Memory Updated">
                      <span className="maiMemoryBadge maiMemoryBadgeBig">🧠 Memory Updated <b aria-hidden="true">✓</b></span>
                    </div>
                  ) : loading.kind === "text" ? (
                    <div className="maiLoadingText" role="status" aria-label={`${loading.label}…`}>
                      <span className="maiLoadingLabel">{loading.label}<span className="maiLoadingDots"><i /><i /><i /></span></span>
                      {progress >= 35 && <span className="maiProgressPill">{progress}%</span>}
                    </div>
                  ) : (
                    <div className="maiImageLoading" role="status" aria-label={`${loading.label}… ${progress}%`}>
                      <span className="maiImageLoadingLabel">{loading.label}<span className="maiLoadingDots"><i /><i /><i /></span></span>
                      <span className="maiProgressPill">{progress}%</span>
                    </div>
                  )}
                </div>
              )}
              {streaming !== null && (
                <div className="maiRow assistant">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/icon.webp" alt="" width={30} height={30} className="maiAvatar" />
                  <div className="maiAnswer"><Markdown text={streaming} /><span className="maiCaret" /></div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="maiComposerWrap">
          {quotaOut && (
            <p className="maiLimitNote">
              
            </p>
          )}
          {videoMode && (
            <div className="maiAttachPreview maiImageModeChip">
              <span className="maiAttachName">🎬 Create video mode — describe it, then send</span>
              <button type="button" aria-label="Turn off video mode" onClick={() => setVideoMode(false)}>✕</button>
            </div>
          )}
          {imageMode && (
            <div className="maiAttachPreview maiImageModeChip">
              <span className="maiAttachName">🎨 Create image mode — describe it, then send</span>
              <button type="button" aria-label="Turn off image mode" onClick={() => setImageMode(false)}>✕</button>
            </div>
          )}
          {attachment && (
            <div className="maiAttachPreview">
              {attachment.kind === "image" && attachment.dataUrl
                ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={attachment.dataUrl} alt="" className="maiAttachThumb" />
                : <span className="maiAttachFileIcon" aria-hidden="true">TXT</span>}
              <span className="maiAttachName">{attachment.name}</span>
              <button type="button" aria-label="Remove attachment" onClick={() => setAttachment(null)}>✕</button>
            </div>
          )}
          {attachError && <p className="maiAttachError" role="alert">{attachError}</p>}
          {plusOpen && (
            <>
              <button type="button" className="maiPlusBackdrop" aria-label="Close menu" onClick={() => setPlusOpen(false)} />
              <div className="maiPlusMenu" role="menu">
                <button type="button" role="menuitem" onClick={() => { setPlusOpen(false); fileRef.current?.click(); }}>
                  <span className="maiPlusIcon">📎</span>
                  <span><b>Add photos &amp; files</b><small>Upload from computer (Ctrl+U)</small></span>
                </button>
                <button type="button" role="menuitem" onClick={() => { setPlusOpen(false); cameraRef.current?.click(); }}>
                  <span className="maiPlusIcon">
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                      <circle cx="12" cy="13" r="4" />
                    </svg>
                  </span>
                  <span><b>Take photo</b><small>Use your camera — then ask or edit</small></span>
                </button>
                <button type="button" role="menuitem" onClick={() => { setPlusOpen(false); setLibrarySearch(""); setLibraryOpen(true); }}>
                  <span className="maiPlusIcon">🗂️</span>
                  <span><b>Add from library</b><small>Browse and search your files</small></span>
                </button>
                <button type="button" role="menuitem" onClick={() => { setPlusOpen(false); setVideoMode(false); setImageMode(true); taRef.current?.focus(); }}>
                  <span className="maiPlusIcon">🎨</span>
                  <span><b>Create image</b><small>Visualize anything</small></span>
                </button>
                <button type="button" role="menuitem" disabled={VIDEO_COMING_SOON} aria-disabled={VIDEO_COMING_SOON} className={VIDEO_COMING_SOON ? "maiPlusLocked" : undefined} onClick={() => { if (VIDEO_COMING_SOON) return; setPlusOpen(false); setImageMode(false); setVideoMode(true); taRef.current?.focus(); }}>
                  <span className="maiPlusIcon">🎬</span>
                  <span><b>Create video {VIDEO_COMING_SOON && <span className="maiSoonBadge">Coming soon</span>}</b><small>{VIDEO_COMING_SOON ? "Video generation is on its way" : "Bring a scene to life"}</small></span>
                  {VIDEO_COMING_SOON && <span className="maiLockIcon" aria-hidden="true">🔒</span>}
                </button>
              </div>
            </>
          )}
          <div className="maiComposer" onClick={() => { if (quotaOut) setLimitOpen(true); else if (!user) openAuth("login"); }}>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,.txt,.md,text/plain,text/markdown" hidden onChange={(e) => { onFileChosen(e.target.files?.[0]); e.target.value = ""; }} />
            {/* capture="environment" opens the rear camera on mobile;
                desktop browsers ignore it and show the file picker. */}
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFileChosen(e.target.files?.[0], true); e.target.value = ""; }} />
            <button type="button" className="maiAttach" title="Add photos, files or create an image" aria-label="Add attachment" aria-haspopup="menu" aria-expanded={plusOpen} onClick={(e) => { e.stopPropagation(); if (quotaOut) setLimitOpen(true); else if (!user) openAuth("login"); else setPlusOpen(!plusOpen); }}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
            <textarea
              ref={taRef}
              value={input}
              rows={1}
              placeholder={quotaOut ? "Public quota used up — resets at midnight" : videoMode ? "Describe the video you want…" : imageMode ? "Describe the image you want…" : "How can I help you today?"}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <button
              type="button"
              className={`maiAttach${imageMode ? " maiAttachOn" : ""}`}
              title={imageMode ? "Image mode on — describe your image" : "Create an image"}
              aria-label="Create an image"
              aria-pressed={imageMode}
              onClick={(e) => { e.stopPropagation(); if (quotaOut) setLimitOpen(true); else if (!user) openAuth("login"); else { setVideoMode(false); setImageMode(!imageMode); taRef.current?.focus(); } }}
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="m21 15-4.5-4.5L6 21" />
              </svg>
            </button>
            <button
              type="button"
              className="maiSend"
              aria-label="Send message"
              disabled={busy || (!input.trim() && !attachment && !quotaOut)}
              onClick={() => send()}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
          </div>
          <p className="maiDisclaimer">
            Menova AI can make mistakes — please verify important information. Free and unlimited for everyone.
            
          </p>
        </div>
      </main>
    
      {editorSrc && user && (
        <ImageEditor
          src={editorSrc.src}
          onClose={() => setEditorSrc(null)}
          onEdit={(instruction, image, mask, maskKind) => {
            const sourceVersion = editorSrc.version;
            setEditorSrc(null);
            const req = parseResizeRequest(instruction);
            if (req) void generateImage(outpaintInstruction(req, instruction), image, instruction, { sourceVersion });
            else void generateImage(instruction, image, undefined, { mask, maskKind, sourceVersion });
          }}
        />
      )}
      {libraryOpen && user && (
        <div className="maiAuthOverlay" role="dialog" aria-modal="true" aria-label="Your library" onClick={() => setLibraryOpen(false)}>
          <div className="maiLibraryCard" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="maiAuthClose" aria-label="Close" onClick={() => setLibraryOpen(false)}>✕</button>
            <h2>Your library</h2>
            <p className="maiAuthSub">Files you attached before in this browser.</p>
            <input className="maiLibrarySearch" value={librarySearch} onChange={(e) => setLibrarySearch(e.target.value)} placeholder="Search your files…" aria-label="Search your files" />
            {visibleLibrary.filter((i) => i.name.toLowerCase().includes(librarySearch.trim().toLowerCase())).length === 0 ? (
              <p className="maiLibraryEmpty">{visibleLibrary.length === 0 ? "No files yet. Attach a photo or file and it will appear here." : "No files match your search."}</p>
            ) : (
              <div className="maiLibraryGrid">
                {library
                  .filter((i) => i.name.toLowerCase().includes(librarySearch.trim().toLowerCase()))
                  .map((item) => (
                    <div key={item.id} className="maiLibraryItem">
                      <button type="button" className="maiLibraryPick" onClick={() => { setAttachment({ kind: item.kind, name: item.name, dataUrl: item.dataUrl, text: item.text }); setLibraryOpen(false); taRef.current?.focus(); }}>
                        {item.kind === "image" && item.dataUrl
                          ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={item.dataUrl} alt="" />
                          : <span className="maiAttachFileIcon">TXT</span>}
                        <span>{item.name}</span>
                      </button>
                      <button type="button" className="maiLibraryDelete" aria-label={`Remove ${item.name} from library`} onClick={() => deleteFromLibrary(item.id)}>✕</button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}
      {authMode && (
        <div className="maiAuthOverlay" role="dialog" aria-modal="true" aria-label={authMode === "login" ? "Log in to Menova AI" : "Create your Menova AI account"} onClick={() => setAuthMode(null)}>
          <div className="maiAuthCard" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="maiAuthClose" aria-label="Close" onClick={() => setAuthMode(null)}>✕</button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/icon.webp" alt="Menova" width={52} height={52} className="maiAuthLogo" />
            <h2>{authMode === "login" ? "Welcome back" : "Create your account"}</h2>
            <p className="maiAuthSub">{authMode === "login" ? "Log in to Menova AI with your Menova account." : "Sign up free to chat with Menova AI."}</p>
            <form onSubmit={submitAuth} className="maiAuthForm">
              {authMode === "signup" && (
                <label>Full name<input required value={authName} onChange={(e) => setAuthName(e.target.value)} placeholder="Your name" autoComplete="name" /></label>
              )}
              <label>Email address<input required type="email" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" /></label>
              <label>Password<PasswordInput required minLength={6} value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} placeholder="At least 6 characters" autoComplete={authMode === "signup" ? "new-password" : "current-password"} /></label>
              {authMode === "signup" && bot.field}
              {authError && <p className="maiAuthError" role="alert">{authError}</p>}
              {authNotice && <p className="maiAuthNotice" role="status">{authNotice}</p>}
              <button type="submit" className="maiAuthContinue" disabled={authBusy}>{authBusy ? "Please wait…" : "Continue"}</button>
            </form>
            <p className="maiAuthSwitch">
              {authMode === "login"
                ? <>Don&apos;t have an account? <button type="button" onClick={() => { setAuthMode("signup"); setAuthError(""); setAuthNotice(""); }}>Sign up</button></>
                : <>Already have an account? <button type="button" onClick={() => { setAuthMode("login"); setAuthError(""); setAuthNotice(""); }}>Log in</button></>}
            </p>
            <p className="maiAuthQuota">Free and unlimited for everyone.</p>
          </div>
        </div>
      )}
    </div>
  );
}
