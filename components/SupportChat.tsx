"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SiteContent } from "@/lib/types";

interface Msg { role: "user" | "assistant"; content: string; offerLead?: boolean }

const CHIPS = ["Packages & price", "Free consultation", "Payment methods", "How to start"];
const STORE_KEY = "menova-support-chat";


/** Safe mini-markdown: **bold**, *italic*, - lists, line breaks. No raw HTML. */
function renderInline(text: string, keyPrefix: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) return <b key={`${keyPrefix}-${i}`}>{part.slice(2, -2)}</b>;
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return <i key={`${keyPrefix}-${i}`}>{part.slice(1, -1)}</i>;
    return part;
  });
}
function ChatText({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = (k: string) => { if (list.length) { blocks.push(<ul key={k}>{list.map((li, i) => <li key={i}>{renderInline(li, `${k}-${i}`)}</li>)}</ul>); list = []; } };
  lines.forEach((line, i) => {
    const m = line.match(/^\s*[-•*]\s+(.*)/);
    if (m) { list.push(m[1]); return; }
    flush(`ul-${i}`);
    if (line.trim()) blocks.push(<p key={`p-${i}`}>{renderInline(line, `p-${i}`)}</p>);
  });
  flush("ul-end");
  return <>{blocks}</>;
}

export default function SupportChat({ content }: { content: SiteContent }) {
  const greeting =
    content.support?.greeting ||
    `Assalamu alaikum! 👋 I'm ${content.brand.name} Support. How can I help?`;
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([{ role: "assistant", content: greeting }]);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const [leadSent, setLeadSent] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Restore conversation for this browser session.
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Msg[];
        if (Array.isArray(parsed) && parsed.length) setMsgs(parsed);
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(msgs.slice(-30))); } catch { /* ignore */ }
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, typing, open]);

  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || typing) return;
    const history = msgs.map((m) => ({ role: m.role, content: m.content }));
    setMsgs((m) => [...m, { role: "user", content: message }]);
    setInput("");
    setTyping(true);
    // Brief typing pause so replies feel natural, not instant-dump.
    const started = Date.now();
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history }),
      });
      const data = (await res.json()) as { reply?: string; offerLead?: boolean; leadCaptured?: boolean };
      if (data.leadCaptured) setLeadSent(true);
      const wait = Math.max(0, 650 - (Date.now() - started));
      await new Promise((r) => setTimeout(r, wait));
      setMsgs((m) => [...m, {
        role: "assistant",
        content: data.reply || "Sorry, something went wrong. Please try again.",
        offerLead: !!data.offerLead,
      }]);
    } catch {
      setMsgs((m) => [...m, { role: "assistant", content: "Sorry, connection problem. Please try again in a moment.", offerLead: true }]);
    } finally {
      setTyping(false);
    }
  }

  async function submitLead(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const lastQuestion = [...msgs].reverse().find((m) => m.role === "user")?.content || "";
    const res = await fetch("/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "contact",
        name: fd.get("name"),
        phone: fd.get("phone"),
        email: fd.get("email"),
        message: `[Support chat] ${lastQuestion}`,
      }),
    });
    if (res.ok) {
      setLeadSent(true);
      setMsgs((m) => [...m, { role: "assistant", content: "ধন্যবাদ! ✅ Your details are saved — our team will contact you shortly." }]);
    } else {
      setMsgs((m) => [...m, { role: "assistant", content: "Please check your email address and try again." }]);
    }
  }

  const showLeadForm = !leadSent && msgs.some((m) => m.offerLead);

  return (
    <>
      <button
        className={`supportBubble ${open ? "open" : ""}`}
        aria-label={open ? "Close support chat" : "Open support chat"}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="supportBubbleIcon" aria-hidden>
          {open ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
              <circle cx="8" cy="12" r="0.6" fill="currentColor" stroke="none" />
              <circle cx="12" cy="12" r="0.6" fill="currentColor" stroke="none" />
              <circle cx="16" cy="12" r="0.6" fill="currentColor" stroke="none" />
            </svg>
          )}
        </span>
        {!open && <span className="supportDot" aria-hidden />}
        <span className="supportBubbleLabel" aria-hidden>{open ? "Close" : "Support"}</span>
      </button>

      {open && (
        <section className="supportPanel" aria-label="Menova Support chat">
          <header className="supportHead">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/icon.webp" alt="" className="supportAvatar" />
            <div>
              <b>Support</b>
              <small><i className="supportOnline" /> Typically replies instantly</small>
            </div>
            <button className="supportClose" aria-label="Close" onClick={() => setOpen(false)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
          </header>

          <div className="supportMsgs" ref={scrollRef}>
            {msgs.map((m, i) => (
              <div key={i} className={`supportMsg ${m.role}`}><ChatText text={m.content} /></div>
            ))}
            {typing && (
              <div className="supportMsg assistant supportTyping" aria-label="Support is typing">
                <i /><i /><i />
              </div>
            )}
            {showLeadForm && (
              <form className="supportLead" onSubmit={submitLead}>
                <b>Leave your details</b>
                <input name="name" placeholder="Your name" required />
                <input name="phone" placeholder="Phone / WhatsApp" required />
                <input name="email" type="email" placeholder="Email" required />
                <button className="btn btnAccent" type="submit">Request a callback</button>
              </form>
            )}
          </div>

          <div className="supportChips">
            {CHIPS.map((chip) => (
              <button key={chip} onClick={() => send(chip)} disabled={typing}>{chip}</button>
            ))}
          </div>

          <form
            className="supportInput"
            onSubmit={(e) => { e.preventDefault(); send(input); }}
          >
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type your question…"
              aria-label="Type your question"
              maxLength={1000}
            />
            <button type="submit" aria-label="Send" disabled={typing || !input.trim()}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            </button>
          </form>
          <p className="supportFoot">Powered by {content.brand.name} · Born To Build</p>
        </section>
      )}
    </>
  );
}
