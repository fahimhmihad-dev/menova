import { NextResponse } from "next/server";
import { getContent } from "@/lib/store";
import { knowledgeAnswer, systemPrompt } from "@/lib/support-bot";

export const dynamic = "force-dynamic";

/** Menova Support chat.
 *  Layer 1: built-in knowledge answers (always works, no key needed).
 *  Layer 2: if AI_API_KEY is set in Vercel env, an OpenAI-compatible
 *  chat endpoint answers with a Menova system prompt; any error falls
 *  back to layer 1. The key never reaches the browser. */

interface HistoryItem { role: "user" | "assistant"; content: string }

async function aiAnswer(message: string, history: HistoryItem[], prompt: string): Promise<string | null> {
  const key = process.env.AI_API_KEY;
  if (!key) return null;
  const base = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.AI_MODEL || "gpt-4o-mini";
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        max_tokens: 400,
        messages: [
          { role: "system", content: prompt },
          ...history.slice(-8),
          { role: "user", content: message },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { message?: string; history?: HistoryItem[] };
  const message = (b.message || "").toString().trim().slice(0, 1000);
  if (!message) return NextResponse.json({ error: "Message required" }, { status: 400 });
  const history = Array.isArray(b.history)
    ? b.history.filter((h) => h && (h.role === "user" || h.role === "assistant") && typeof h.content === "string")
        .map((h) => ({ role: h.role, content: h.content.slice(0, 1000) }))
    : [];

  const { content } = await getContent();

  const ai = await aiAnswer(message, history, systemPrompt(content));
  if (ai) return NextResponse.json({ reply: ai, source: "ai" });

  return NextResponse.json(knowledgeAnswer(message, content));
}
