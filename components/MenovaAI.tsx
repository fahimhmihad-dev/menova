"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ThemeToggle from "@/components/ThemeToggle";
import PasswordInput from "@/components/PasswordInput";
import { getBrowserSupabase, friendlyAuthError } from "@/lib/supabase-browser";
import { useBotCheck } from "@/components/BotCheck";
import { isDisposableEmail, DISPOSABLE_EMAIL_ERROR } from "@/lib/bot-guard";

/** Menova AI (/ai) — ChatGPT-style chat interface in Menova branding.
 *  Sidebar (new chat, localStorage history, live daily quota widget),
 *  message thread with markdown + code copy, rounded composer.
 *  Backend: POST /api/ai/chat, GET /api/ai/quota. */

interface Msg { role: "user" | "assistant"; content: string }
interface Chat { id: string; title: string; messages: Msg[]; updatedAt: number }
interface Quota { limit: number; used: number; remaining: number; resetAt: string; tracked: boolean }
interface AiUser { id: string; email: string; name: string }
type AuthMode = "login" | "signup";

const STORE_KEY = "menova-ai-chats";

const SUGGESTIONS = [
  { icon: "💡", title: "Give me a business idea", sub: "Online business in Bangladesh on a small budget" },
  { icon: "📝", title: "Write a Facebook caption", sub: "A selling caption for my product" },
  { icon: "💻", title: "Explain this code", sub: "Any HTML, CSS or JavaScript problem" },
  { icon: "🌐", title: "Translate to English", sub: "Turn my text into professional English" },
];

/* ---------- tiny safe markdown renderer (no innerHTML) ---------- */

function inline(text: string, keyBase: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${keyBase}-${i++}`;
    if (tok.startsWith("**")) parts.push(<strong key={k}>{tok.slice(2, -2)}</strong>);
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

function Markdown({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = text.split("\n");
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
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
        !/^#{1,3}\s/.test(lines[i]) &&
        !/^\s*[-*]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i])
      ) buf.push(lines[i++]);
      blocks.push(<p key={key++}>{inline(buf.join(" "), `p${key}`)}</p>);
    }
  }
  return <div className="maiMd">{blocks}</div>;
}

/* ---------- main component ---------- */

export default function MenovaAI() {
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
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
  const limitShownRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const active = chats.find((c) => c.id === activeId) || null;
  const messages = active?.messages || [];
  const quotaOut = quota !== null && quota.remaining <= 0;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Chat[];
        if (Array.isArray(parsed)) setChats(parsed.filter((c) => c && c.id && Array.isArray(c.messages)));
      }
    } catch { /* ignore */ }
    fetch("/api/ai/quota")
      .then((r) => r.json())
      .then((q) => setQuota(q as Quota))
      .catch(() => {});
    if (new URLSearchParams(window.location.search).get("limit") === "1") setLimitOpen(true);
    const authParam = new URLSearchParams(window.location.search).get("auth");
    if (authParam === "login" || authParam === "signup") setAuthMode(authParam);
    const sb = getBrowserSupabase();
    if (!sb) { setAuthChecked(true); return; }
    const apply = (u: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null) => {
      if (!u) { setUser(null); return; }
      const meta = u.user_metadata || {};
      const name = String(meta.name || meta.full_name || "").trim();
      setUser({ id: u.id, email: u.email || "", name: name || (u.email || "").split("@")[0] });
    };
    sb.auth.getSession().then(({ data }) => { apply(data.session?.user ?? null); setAuthChecked(true); }).catch(() => setAuthChecked(true));
    const { data: sub } = sb.auth.onAuthStateChange((_e, session) => { apply(session?.user ?? null); setAuthChecked(true); });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (quotaOut && !limitShownRef.current) { limitShownRef.current = true; setLimitOpen(true); }
    if (!quotaOut) limitShownRef.current = false;
  }, [quotaOut]);

  const persist = useCallback((next: Chat[]) => {
    setChats(next);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(next.slice(0, 50))); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, streaming, busy]);

  function newChat() {
    setActiveId(null);
    setInput("");
    setSidebarOpen(false);
    taRef.current?.focus();
  }

  function deleteChat(id: string) {
    persist(chats.filter((c) => c.id !== id));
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
  async function logout() {
    const sb = getBrowserSupabase();
    await sb?.auth.signOut().catch(() => {});
    setUser(null);
  }

  async function send(textRaw?: string) {
    const text = (textRaw ?? input).trim();
    if (quotaOut) { setLimitOpen(true); return; }
    if (requireLogin()) return;
    if (!text || busy) return;
    setInput("");
    if (taRef.current) taRef.current.style.height = "auto";

    const userMsg: Msg = { role: "user", content: text };
    let chatId = activeId;
    let baseChats = chats;
    let history: Msg[] = [];
    if (!chatId) {
      chatId = `c${Date.now().toString(36)}`;
      const chat: Chat = {
        id: chatId,
        title: text.slice(0, 48),
        messages: [userMsg],
        updatedAt: Date.now(),
      };
      baseChats = [chat, ...chats];
      setActiveId(chatId);
    } else {
      const cur = chats.find((c) => c.id === chatId);
      history = cur?.messages || [];
      baseChats = chats.map((c) =>
        c.id === chatId ? { ...c, messages: [...c.messages, userMsg], updatedAt: Date.now() } : c,
      );
    }
    persist(baseChats);
    setBusy(true);
    setStreaming(null);

    let reply = "";
    try {
      const sb = getBrowserSupabase();
      const { data: sessionData } = sb
        ? await sb.auth.getSession().catch(() => ({ data: { session: null } }))
        : { data: { session: null } };
      const accessToken = sessionData.session?.access_token;
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ message: text, history }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        quota?: Quota;
        error?: string;
      };
      if (data.quota) setQuota(data.quota);
      if (res.status === 401 || data.error === "login_required") {
        setBusy(false);
        setUser(null);
        persist(chats);
        setActiveId(activeId);
        openAuth("login");
        return;
      }
      if (data.error === "quota_exhausted") {
        setBusy(false);
        limitShownRef.current = true;
        setLimitOpen(true);
        persist(chats);
        setActiveId(activeId);
        return;
      }
      reply = data.reply || "Sorry, no reply was received. Please try again.";
    } catch {
      reply = "Sorry, there was a connection problem. Please try again.";
    }
    setBusy(false);

    // Typewriter reveal so it feels like streaming.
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
          ? { ...c, messages: [...c.messages, { role: "assistant" as const, content: reply }], updatedAt: Date.now() }
          : c,
      ),
    );
  }

  const quotaPct = quota ? Math.round((quota.remaining / quota.limit) * 100) : 100;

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

        <div className="maiHistory">
          <p className="maiHistoryLabel">Recent chats</p>
          {chats.length === 0 && <p className="maiHistoryEmpty">No chats yet.<br />Ask your first question!</p>}
          {chats.map((c) => (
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

        <div className="maiQuota">
          <div className="maiQuotaRow">
            <span className="maiQuotaLabel">Public quota</span>
            <strong>{quota ? `${quota.remaining} / ${quota.limit} left` : "… / 500 left"}</strong>
          </div>
          <div className="maiQuotaBar" role="progressbar" aria-valuenow={quotaPct} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${quotaPct}%` }} className={quotaPct <= 10 ? "low" : ""} />
          </div>
          <p>
            {quotaOut
              ? "Today's public quota is used up — it resets at midnight."
              : `Shared by everyone — ${quota?.limit ?? 500} free messages a day in total, not per user. Resets at midnight.`}
          </p>
        </div>

        <div className="maiSideAuth">
          {authChecked && !user && (
            <>
              <p>Log in to start chatting. The public quota above is shared by everyone.</p>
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
              <button type="button" className="maiLogout" onClick={logout}>Log out</button>
            </div>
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
              Menova AI
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {modelOpen && (
              <div className="maiModelMenu">
                <div className="maiModelItem on">
                  <b>Menova AI</b>
                  <small>Fast and free — 500 shared messages a day</small>
                </div>
                <div className="maiModelItem disabled">
                  <b>Menova AI Pro</b>
                  <small>Coming soon</small>
                </div>
              </div>
            )}
          </div>
          <span className="maiQuotaPill" title="Public quota shared by everyone — resets at midnight">
            <span className="maiQuotaLabel">Public quota</span><b>{quota ? `${quota.remaining} / ${quota.limit} left` : "… / 500 left"}</b>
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
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/icon.webp" alt="" width={56} height={56} className="maiEmptyLogo" />
              <h1>Hello, I'm <span>Menova AI</span></h1>
              <p>How can I help you today? Ask me anything.</p>
              <div className="maiSuggest">
                {SUGGESTIONS.map((s) => (
                  <button key={s.title} type="button" onClick={() => send(`${s.title} — ${s.sub}`)}>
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
                    <div className="maiBubble">{m.content}</div>
                  </div>
                ) : (
                  <div key={i} className="maiRow assistant">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/brand/icon.webp" alt="Menova AI" width={30} height={30} className="maiAvatar" />
                    <div className="maiAnswer"><Markdown text={m.content} /></div>
                  </div>
                ),
              )}
              {busy && (
                <div className="maiRow assistant">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/icon.webp" alt="" width={30} height={30} className="maiAvatar" />
                  <div className="maiTyping" aria-label="Menova AI is typing"><i /><i /><i /></div>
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
              Today's public quota (500 shared messages) is used up. It resets at midnight — please come back then.
            </p>
          )}
          <div className="maiComposer" onClick={() => { if (quotaOut) setLimitOpen(true); else if (!user) openAuth("login"); }}>
            <button type="button" className="maiAttach" disabled title="Attachments coming soon" aria-label="Add attachment (coming soon)">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
            <textarea
              ref={taRef}
              value={input}
              rows={1}
              placeholder={quotaOut ? "Public quota used up — resets at midnight" : user ? "Ask anything…" : "Log in to ask anything…"}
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
            <button type="button" className="maiAttach" disabled title="Voice input coming soon" aria-label="Voice input (coming soon)">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3" />
              </svg>
            </button>
            <button
              type="button"
              className="maiSend"
              aria-label="Send message"
              disabled={busy || (!input.trim() && !quotaOut)}
              onClick={() => send()}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
          </div>
          <p className="maiDisclaimer">
            Menova AI can make mistakes — please verify important information. Public quota is shared by all users and resets at midnight.
            {quota && !quota.tracked ? " Quota count is an estimate." : ""}
          </p>
        </div>
      </main>
    
      {limitOpen && (
        <div className="maiAuthOverlay" role="alertdialog" aria-modal="true" aria-label="Daily Public Free Limit Ended" onClick={() => setLimitOpen(false)}>
          <div className="maiAuthCard maiLimitCard" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="maiAuthClose" aria-label="Close" onClick={() => setLimitOpen(false)}>✕</button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/icon.webp" alt="Menova" width={52} height={52} className="maiAuthLogo" />
            <h2>Daily Public Free Limit Ended</h2>
            <p className="maiAuthSub">Come back tomorrow — the free quota resets at midnight.</p>
            <p className="maiAuthQuota">Public quota today: 0/500 left — shared by everyone.</p>
            <button type="button" className="maiAuthContinue maiLimitOk" onClick={() => setLimitOpen(false)}>OK</button>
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
            <p className="maiAuthQuota">Public quota today: {quota ? `${quota.remaining}/${quota.limit} left` : "…/500 left"} — shared by everyone, resets at midnight.</p>
          </div>
        </div>
      )}
    </div>
  );
}
