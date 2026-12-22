import sharp from "sharp";
import { classifyImagePrompt, type ImageStyle } from "./image-prompt";

/**
 * Menova AI image architecture
 * ----------------------------
 * 1. AI Orchestrator  — planImageRequest(): classifies intent
 *    (generate / edit / reference / background-remove), visual style and
 *    instruction language, and produces the execution plan.
 * 2. Generation Engine — app/api/ai/image/route.ts provider chain for
 *    text-to-image (first success wins).
 * 3. Editing Engine    — same route, edit chain for attached images;
 *    never silently generates an unrelated image instead of editing.
 * 4. Quality Control   — qualityControlImage(): validates size, format,
 *    dimensions, blank/placeholder cards; a failed image is rejected and
 *    the engine retries the next provider. QC + plan are logged to
 *    ai_events (admin only). Provider names never reach the UI.
 */

export type ImageIntent = "generate" | "edit" | "reference" | "background-remove";
export type ImageLanguage = "bangla" | "banglish" | "english";

export interface ImagePlan {
  intent: ImageIntent;
  style: ImageStyle;
  language: ImageLanguage;
  preserveIdentity: boolean;
  localizedEdit: boolean;
  steps: string[];
}

const BANGLISH = /\b(ekta|akta|chobi|chhobi|banaw|banao|kore|daw|dao|er|moto|motoh|chai|lagbe|rong|lal|sobuj|nil|holud|kalo|sada|manush|meye|chele|kukur|biral|gach|phul|bari|ghor|pichone|samne|pashe|upore|niche|soriye|bodle|change kore)\b/i;

export function detectImageLanguage(prompt: string): ImageLanguage {
  if (/[\u0980-\u09FF]/.test(prompt)) return "bangla";
  if (BANGLISH.test(prompt)) return "banglish";
  return "english";
}

export function planImageRequest(prompt: string, hasInputImage: boolean): ImagePlan {
  const style = classifyImagePrompt(prompt);
  const language = detectImageLanguage(prompt);
  let intent: ImageIntent = "generate";
  if (hasInputImage && /remove (the )?background|background remove|transparent background|bg remove|পেছনের.*(সর|মুছ)|background (soriye|muche)/i.test(prompt)) {
    intent = "background-remove";
  } else if (hasInputImage && /\b(like this|same (style|person|face|character)|reference|in this style)\b|এর মতো|er moto|motoh kore/i.test(prompt)) {
    intent = "reference";
  } else if (hasInputImage) {
    intent = "edit";
  }
  const editing = intent !== "generate";
  return {
    intent,
    style,
    language,
    preserveIdentity: editing,
    localizedEdit: intent === "edit" || intent === "background-remove",
    steps: [
      `orchestrator:intent=${intent},style=${style},lang=${language}`,
      editing ? "editing-engine:provider-chain" : "generation-engine:provider-chain",
      "quality-control:validate-or-retry-next-provider",
    ],
  };
}

export interface QcResult {
  ok: boolean;
  reasons: string[];
  width: number;
  height: number;
  format: string;
  bytes: number;
}

/** Branded "busy" placeholder cards some free upstreams return with
 *  HTTP 200: solid cream bands top + lower quarter. Never show them. */
export async function isBusyPlaceholder(buf: Buffer): Promise<boolean> {
  try {
    const { data, info } = await sharp(buf).resize(96, 96, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const cream = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels;
      return data[i] > 242 && data[i + 1] > 232 && data[i + 1] < 253 && data[i + 2] > 205 && data[i + 2] < 245 && data[i] - data[i + 2] > 10;
    };
    const rowFrac = (y: number) => {
      let hit = 0;
      for (let x = 0; x < info.width; x++) if (cream(x, y)) hit++;
      return hit / info.width;
    };
    const hasBand = (y0: number, y1: number) => {
      let run = 0;
      for (let y = y0; y < y1; y++) { run = rowFrac(y) > 0.75 ? run + 1 : 0; if (run >= 4) return true; }
      return false;
    };
    return hasBand(0, 16) && hasBand(64, 96);
  } catch { return false; }
}

/** Quality Control gate: every candidate image must pass before it is
 *  shown; failures make the engine retry the next provider. */
export async function qualityControlImage(buf: Buffer): Promise<QcResult> {
  const reasons: string[] = [];
  let width = 0, height = 0, format = "";
  if (buf.length < 5_000) reasons.push("too-small-bytes");
  if (buf.length > 8 * 1024 * 1024) reasons.push("oversize");
  try {
    const meta = await sharp(buf).metadata();
    width = meta.width ?? 0;
    height = meta.height ?? 0;
    format = meta.format ?? "";
    if (!["jpeg", "png", "webp"].includes(format)) reasons.push(`bad-format:${format || "unknown"}`);
    if (width < 256 || height < 256) reasons.push(`too-small:${width}x${height}`);
    const aspect = height ? width / height : 0;
    if (aspect < 0.35 || aspect > 2.8) reasons.push(`bad-aspect:${aspect.toFixed(2)}`);
    if (!reasons.length) {
      const stats = await sharp(buf).stats();
      const maxStdev = Math.max(...stats.channels.slice(0, 3).map((c) => c.stdev));
      if (maxStdev < 3) reasons.push("blank-image");
    }
  } catch {
    reasons.push("undecodable");
  }
  if (!reasons.length && (await isBusyPlaceholder(buf))) reasons.push("busy-placeholder");
  return { ok: reasons.length === 0, reasons, width, height, format, bytes: buf.length };
}

export function qcLogLine(plan: ImagePlan, qc: QcResult): string {
  return `plan:${plan.intent}/${plan.style}/${plan.language} qc:${qc.ok ? "pass" : "fail:" + qc.reasons.join(",")} ${qc.width}x${qc.height} ${qc.format} ${Math.round(qc.bytes / 1024)}KB`;
}
