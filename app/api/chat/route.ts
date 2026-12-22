import { NextResponse } from "next/server";
import { getContent, upsertChatLead } from "@/lib/store";
import { knowledgeAnswer, systemPrompt } from "@/lib/support-bot";
import { extractChatLead, type ExtractedChatLead } from "@/lib/chat-lead";

export const dynamic = "force-dynamic";

/** Menova Support chat.
 *  Layer 1: built-in knowledge answers (always works, no key needed).
 *  Layer 2: Gemini primary (AI_API_KEY / AI_BASE_URL / AI_MODEL,
 *  default gemini-2.5-flash — best Bangla), NVIDIA fallback; any
 *  error falls back to layer 1. Keys never reach the browser.
 *  Lead capture: when the customer shares a Bangladeshi phone number in
 *  the chat, the lead is saved server-side to public.leads
 *  (kind='chatbot') BEFORE any "received" confirmation is sent — the AI
 *  alone must never claim details were saved. */

interface HistoryItem { role: "user" | "assistant"; content: string }

async function aiAnswer(message: string, history: HistoryItem[], prompt: string): Promise<string | null> {
  const providers = [
    ...(process.env.AI_API_KEY ? [{ key: process.env.AI_API_KEY, base: (process.env.AI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/$/, ""), model: process.env.AI_MODEL || "gemini-2.5-flash" }] : []),
    ...(process.env.NVIDIA_API_KEY ? [{ key: process.env.NVIDIA_API_KEY, base: "https://integrate.api.nvidia.com/v1", model: process.env.NVIDIA_MODEL || "z-ai/glm-5.3-flash" }] : []),
  ];
  for (const { key, base, model } of providers) {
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
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) continue;
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (text) return text;
  } catch {
    // try next provider
  }
  }
  return null;
}

function confirmation(lead: ExtractedChatLead, updated: boolean): string {
  const bits = [
    lead.name ? `Name: ${lead.name}` : "",
    `Phone: ${lead.phone}`,
    lead.plan ? `Package: ${lead.plan}` : "",
    lead.project ? `Project: ${lead.project}` : "",
  ].filter(Boolean);
  const missing = !lead.name
    ? "\nCould you also tell me your name?"
    : !lead.project
      ? "\nCould you briefly tell me what kind of website you want to make?"
      : "";
  return `✅ ${updated ? "Your details are updated" : "Thank you! Your details are saved"} — our team will contact you soon for your free consultation.\n${bits.join("\n")}${missing}`;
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

  // 1) Lead capture first: phone in chat -> save to Admin Leads now.
  const lead = extractChatLead(history, message, content.pricing.plans.map((p) => p.name));
  let leadSaved: "created" | "updated" | null = null;
  let leadError = false;
  if (lead) {
    try {
      leadSaved = await upsertChatLead({
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        plan: lead.plan,
        message: lead.project || "Support chat callback request (project details not shared yet)",
      });
    } catch {
      leadError = true;
    }
  }

  // 2) Answer (AI, else built-in knowledge).
  const ai = await aiAnswer(message, history, systemPrompt(content));
  const base = ai
    ? { reply: ai, source: "ai" as const, offerLead: false }
    : knowledgeAnswer(message, content);

  // 3) Confirmation only reflects what the server actually did.
  if (lead && leadSaved) {
    const confirm = confirmation(lead, leadSaved === "updated");
    // If the answer already claims receipt, keep it and append the
    // server-verified summary; otherwise the confirmation stands alone
    // when the base answer is a generic fallback.
    const reply = base.source === "ai" ? `${base.reply}\n\n${confirm}` : confirm;
    return NextResponse.json({ reply, source: base.source, offerLead: false, leadCaptured: true });
  }
  if (lead && leadError) {
    return NextResponse.json({
      reply: `Sorry, I could not save your details just now. Please use the callback form below or call us at ${content.footer.phone} — we don't want to miss your request.`,
      source: base.source,
      offerLead: true,
      leadCaptured: false,
    });
  }
  return NextResponse.json(base);
}
