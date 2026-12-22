import { createClient } from "@supabase/supabase-js";

/** Menova AI per-user memory / learning.
 *  Durable preferences and facts a user shares (name, city, language,
 *  likes/dislikes, projects, goals, how they like answers) are stored
 *  per account in public.ai_memories (RLS enabled, no public policies —
 *  only the server service-role key can read/write) and injected into
 *  that user's system prompt so replies feel personal and human.
 *  Isolation: every query is scoped by user_id; one account can never
 *  see another account's memories. Secrets (passwords, OTPs, card
 *  numbers, keys) are never stored. All operations are best-effort and
 *  must never break a chat request. */

export interface AiMemory { id: string; memory: string; category: string | null; created_at: string }

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

const MAX_MEMORIES = 60;

export async function getMemories(userId: string): Promise<AiMemory[]> {
  try {
    const sb = admin(); if (!sb || !userId) return [];
    const { data } = await sb.from("ai_memories")
      .select("id,memory,category,created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(MAX_MEMORIES);
    return (data as AiMemory[]) || [];
  } catch { return []; }
}

export function memoryPromptBlock(memories: AiMemory[]): string {
  if (!memories.length) return "";
  const lines = memories.map((m) => `- ${m.memory}`).join("\n");
  return `\n\nWhat you remember about this user from previous conversations (use naturally to personalize replies — greet by name when fitting, match their preferred language/style, remember their projects and preferences; never recite this list unprompted, never mention "memory storage" or databases, and if the user corrects something, follow the correction):\n${lines}`;
}

const SECRET_RE = /(password|otp|pin code|card number|cvv|secret key|api key|পাসওয়ার্ড|ওটিপি)/i;

export async function saveMemories(userId: string, items: { memory: string; category?: string }[]): Promise<number> {
  try {
    const sb = admin(); if (!sb || !userId || !items.length) return 0;
    const existing = await getMemories(userId);
    const seen = new Set(existing.map((m) => m.memory.toLowerCase().trim()));
    const fresh = items
      .map((i) => ({ memory: (i.memory || "").trim().slice(0, 240), category: (i.category || "general").slice(0, 40) }))
      .filter((i) => i.memory.length >= 4 && !SECRET_RE.test(i.memory) && !seen.has(i.memory.toLowerCase()));
    if (!fresh.length) return 0;
    const { error } = await sb.from("ai_memories")
      .insert(fresh.map((f) => ({ user_id: userId, memory: f.memory, category: f.category })));
    if (error) return 0;
    // Cap: prune oldest beyond MAX_MEMORIES.
    const all = await getMemories(userId);
    if (all.length > MAX_MEMORIES) {
      const excess = all.slice(MAX_MEMORIES).map((m) => m.id);
      await sb.from("ai_memories").delete().in("id", excess).eq("user_id", userId);
    }
    return fresh.length;
  } catch { return 0; }
}

export async function forgetMemories(userId: string, match?: string): Promise<number> {
  try {
    const sb = admin(); if (!sb || !userId) return 0;
    if (!match) {
      const existing = await getMemories(userId);
      await sb.from("ai_memories").delete().eq("user_id", userId);
      return existing.length;
    }
    const words = match.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const existing = await getMemories(userId);
    const hit = existing.filter((m) => words.some((w) => m.memory.toLowerCase().includes(w)));
    if (hit.length) await sb.from("ai_memories").delete().in("id", hit.map((m) => m.id)).eq("user_id", userId);
    return hit.length;
  } catch { return 0; }
}

/** Cheap heuristic: only spend an extraction call when the message
 *  looks like it carries a durable fact/preference (EN/Bangla/Banglish). */
export function mayContainMemory(message: string): boolean {
  if (message.length < 8 || message.length > 2000) return false;
  return /(my name|i am|i'm|ami |amar |আমি|আমার|i live|thaki|থাকি|i like|i love|i hate|i prefer|pochondo|পছন্দ|valo lage|ভালো লাগে|remember|mone rekho|মনে রেখো|from now|ekhon theke|এখন থেকে|always|sob somoy|সবসময়|never|kokhono|কখনো|my (job|work|business|shop|website|project|goal|dream|age|city|district|university|school|college)|kaj kori|কাজ করি|business|dokane|দোকান|call me|dako|ডাকো|bangla(y|te)? (bolo|reply|answer)|english e (bolo|reply)|short (e|answer)|boro kore|details e)/i.test(message);
}

export type MemoryCommand =
  | { type: "list" }
  | { type: "forget-all" }
  | { type: "forget"; match: string }
  | null;

export function memoryCommand(message: string): MemoryCommand {
  const m = message.trim();
  if (/(what do you remember|what.*you know about me|amar somporke ki (jano|mone)|আমার সম্পর্কে কী|কী মনে রেখেছ|ki ki mone rekhecho|show.*memor|tomar memory)/i.test(m)) return { type: "list" };
  if (/(forget everything|forget all|sob bhule jao|সব ভুলে যাও|memory (clear|delete|muche)|মেমোরি মুছে)/i.test(m)) return { type: "forget-all" };
  const f = m.match(/(?:forget|bhule jao|ভুলে যাও)\s+(?:that\s+|je\s+|যে\s+)?(.{3,120})/i);
  if (f) return { type: "forget", match: f[1].trim() };
  return null;
}

export function isBanglaText(s: string): boolean { return /[\u0980-\u09FF]/.test(s); }
export function isBanglishText(s: string): boolean {
  return /\b(ami|amar|tumi|tomar|ki|kemon|acho|bolo|koro|hobe|lagbe|chai|ekhon|theke|mone|rekho|bhule|jao|somporke|jano)\b/i.test(s);
}
