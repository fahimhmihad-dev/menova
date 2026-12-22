/** Aspect/size requests on an EXISTING image.
 *
 *  User correction 2026-12-22: border add/remove resizing is
 *  "faltu" — no blurred padding, no letterbox, no plain crop. When
 *  an aspect/size is requested on an existing image, the AI edit
 *  engine regenerates/outpaints it to that exact size, extending
 *  the scene so it fills the whole frame edge to edge. This module
 *  only DETECTS a pure aspect request and builds the outpaint
 *  instruction; generation with an aspect is likewise exact-size
 *  (lib/image-aspect.ts + the image route's provider dimensions).
 */

import { parseRequestedAspect } from "./image-aspect";

export interface ResizeRequest {
  label: string;
  /** width / height, or null to keep the original ratio */
  ratio: number | null;
  /** long-edge size in px */
  size: number;
}

const NAMED: { re: RegExp; label: string; ratio: number }[] = [
  { re: /\b(youtube|thumbnail|landscape|wide ?screen|16\s*[:x/]\s*9)\b/, label: "16:9", ratio: 16 / 9 },
  { re: /\b(story|reel|tiktok|shorts|vertical|9\s*[:x/]\s*16)\b/, label: "9:16", ratio: 9 / 16 },
  { re: /\b(square|1\s*[:x/]\s*1)\b/, label: "1:1", ratio: 1 },
  { re: /\b(portrait|4\s*[:x/]\s*5)\b/, label: "4:5", ratio: 4 / 5 },
  { re: /\b(3\s*[:x/]\s*4)\b/, label: "3:4", ratio: 3 / 4 },
  { re: /\b(4\s*[:x/]\s*3)\b/, label: "4:3", ratio: 4 / 3 },
  { re: /\b(3\s*[:x/]\s*2)\b/, label: "3:2", ratio: 3 / 2 },
  { re: /\b(2\s*[:x/]\s*3)\b/, label: "2:3", ratio: 2 / 3 },
  { re: /\b(21\s*[:x/]\s*9)\b/, label: "21:9", ratio: 21 / 9 },
];

/** Words that may surround a pure resize request without turning it
 *  into a creative edit. Anything left over after removing these (and
 *  the ratio itself) means the user wants something else changed too,
 *  so it is NOT a pure resize and stays with the edit engine. */
const FILLER =
  /\b(please|plz|can you|could you|will you|just|only|resize|resized|resizing|size|aspect|ratio|dimension|dimensions|make|made|change|changed|convert|converted|set|turn|crop|cropped|pad|fit|adjust|scale|image|picture|photo|pic|this|that|it|the|a|an|to|into|in|for|of|with|without|keeping|keep|original|same|koro|koren|kor|banao|banaw|baniye|daw|dao|chobi|chhobi|eta|etake|eita|youtube|thumbnail|landscape|widescreen|wide|screen|story|reel|tiktok|shorts|vertical|square|portrait)\b|ছবিটাকে|ছবিটা|ছবি|এটাকে|এটা|করো|করেন|বানাও|বানিয়ে|দাও|রিসাইজ|সাইজ|অনুপাত/g;

/**
 * Detect a pure resize instruction: "16:9", "resize to 16:9",
 * "make it 9:16", "youtube thumbnail size", "1920x1080",
 * "ছবিটা 16:9 করো", "16:9 koro". Returns null for anything that
 * also asks for a content change ("make background beach 16:9").
 */
export function parseResizeRequest(text: string): ResizeRequest | null {
  const raw = text.trim();
  if (!raw || raw.length > 120) return null;
  const t = raw.toLowerCase().replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));

  // Explicit pixel dimensions, e.g. 1920x1080 / 1080×1350.
  const dim = t.match(/\b(\d{3,4})\s*[x×]\s*(\d{3,4})\b/);
  let label = "";
  let ratio: number | null = null;
  let size = 1024;
  let matched = "";
  if (dim) {
    const w = Number(dim[1]);
    const h = Number(dim[2]);
    if (w < 64 || h < 64 || w > 4096 || h > 4096) return null;
    ratio = w / h;
    size = Math.max(w, h);
    label = `${w}×${h}`;
    matched = dim[0];
  } else {
    // Any explicit a:b ratio (16:9, 4:5, 1:1, ...).
    const r = t.match(/\b(\d{1,2})\s*[:/x×]\s*(\d{1,2})\b/);
    if (r) {
      const a = Number(r[1]);
      const b = Number(r[2]);
      if (!a || !b || a > 32 || b > 32) return null;
      ratio = a / b;
      label = `${a}:${b}`;
      matched = r[0];
    } else {
      const named = NAMED.find((n) => n.re.test(t));
      // A named format alone ("thumbnail") is only a resize when the
      // user also says resize/size/make — otherwise it may be a
      // generation request ("make a youtube thumbnail of a cat").
      if (!named) return null;
      if (!/\b(resize|size|aspect|ratio|dimension|fit|crop)\b|রিসাইজ|সাইজ/.test(t)) return null;
      ratio = named.ratio;
      label = named.label;
      matched = t.match(named.re)?.[0] ?? "";
    }
  }

  // Optional long-edge size, e.g. "16:9 1920px".
  const px = t.match(/\b(512|768|1024|1280|1600|1920|2048)\s*(px|pixels?)?\b/);
  if (px && !dim) size = Number(px[1]);

  const rest = t
    .replace(matched, " ")
    .replace(/\b(512|768|1024|1280|1600|1920|2048)\s*(px|pixels?)?\b/g, " ")
    .replace(FILLER, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  if (rest) return null;
  return { label, ratio, size };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const i = new Image();
    if (!src.startsWith("data:")) i.crossOrigin = "anonymous";
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = src;
  });
}

/**
 * Cover-crop to an exact aspect ratio (fills the frame, centre crop).
 * Used for GENERATED images delivered through the browser fallback:
 * the watermark strip crop changes the ratio (1280x720 -> 1280x666),
 * so this restores the exact requested 16:9 with the scene filling
 * the frame. Never use for an aspect request on a user's existing
 * image — that goes to the AI outpaint edit (outpaintInstruction).
 */
export async function fitImageAspectClient(
  src: string,
  ratio: number,
  size = 1280,
): Promise<{ image: string; width: number; height: number }> {
  const img = await loadImage(src);
  const outW = ratio >= 1 ? size : Math.max(64, Math.round(size * ratio));
  const outH = ratio >= 1 ? Math.max(64, Math.round(size / ratio)) : size;
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const scale = Math.max(outW / img.naturalWidth, outH / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  ctx.drawImage(img, (outW - dw) / 2, (outH - dh) / 2, dw, dh);
  return { image: canvas.toDataURL("image/jpeg", 0.92), width: outW, height: outH };
}

/**
 * Instruction sent to the AI edit engine for a pure aspect/size
 * request on an existing image: outpaint/regenerate to the exact
 * dimensions, scene filling the frame, NO border/padding/letterbox.
 * Explicit WxH in the text lets the server parse the exact output
 * size (lib/image-aspect.ts) and pass it to providers.
 */
export function outpaintInstruction(req: ResizeRequest, typed: string): string {
  const ratio = req.ratio ?? 1;
  // Canonical size for a bare ratio (16:9 -> 1280x720); an explicit
  // pixel size / long edge from the user wins ("16:9 1920px").
  const canonical = parseRequestedAspect(typed);
  let width: number;
  let height: number;
  if (req.label.includes("×")) {
    width = Math.round(ratio >= 1 ? req.size : req.size * ratio);
    height = Math.round(ratio >= 1 ? req.size / ratio : req.size);
  } else if (req.size !== 1024) {
    width = Math.round(ratio >= 1 ? req.size : req.size * ratio);
    height = Math.round(ratio >= 1 ? req.size / ratio : req.size);
  } else if (canonical) {
    width = canonical.width;
    height = canonical.height;
  } else {
    width = Math.round(ratio >= 1 ? 1024 : 1024 * ratio);
    height = Math.round(ratio >= 1 ? 1024 / ratio : 1024);
  }
  return (
    `Outpaint and regenerate this image to exactly ${width}x${height} (${req.label}). ` +
    "Extend and continue the existing scene naturally so it fills the entire frame edge to edge. " +
    "No blurred border, no letterbox bars, no padding, no frame, no empty margins. " +
    "Keep the same subject, people, composition, colours and style; preserve any existing text exactly as written and add no new text."
  );
}
