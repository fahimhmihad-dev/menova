/** Pure client-side image resize.
 *
 *  Resizing must NEVER go through the AI edit engine: an AI model
 *  regenerates the picture and garbles any text in it (2026-12-22:
 *  "16:9" turned a thumbnail into nonsense lettering). A resize is
 *  just geometry, so it is done on a canvas from the original
 *  pixels. The whole original image is kept (contain) and the extra
 *  space for the new aspect ratio is padded with a blurred, scaled
 *  copy of the same image — nothing is cropped off, so text at the
 *  edges survives intact.
 */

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
 * Resize on canvas only — no AI, no network. Whole original image is
 * preserved (contain); padding is a blurred cover copy of the same
 * image so the result looks intentional instead of letterboxed.
 * Returns a JPEG data URL plus the output dimensions.
 */
export async function resizeImageClient(
  src: string,
  ratio: number | null,
  size = 1024,
): Promise<{ image: string; width: number; height: number }> {
  const img = await loadImage(src);
  const srcRatio = img.naturalWidth / img.naturalHeight;
  const r = ratio ?? srcRatio;
  const outW = r >= 1 ? size : Math.max(64, Math.round(size * r));
  const outH = r >= 1 ? Math.max(64, Math.round(size / r)) : size;
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (Math.abs(srcRatio - r) > 0.01) {
    // Pad background: cover-fit copy, blurred + slightly darkened.
    const coverScale = Math.max(outW / img.naturalWidth, outH / img.naturalHeight) * 1.08;
    const bw = img.naturalWidth * coverScale;
    const bh = img.naturalHeight * coverScale;
    ctx.save();
    try { ctx.filter = "blur(28px) brightness(0.82)"; } catch { /* older canvas */ }
    ctx.drawImage(img, (outW - bw) / 2, (outH - bh) / 2, bw, bh);
    ctx.restore();
  }
  // Foreground: the untouched original, fully visible.
  const fitScale = Math.min(outW / img.naturalWidth, outH / img.naturalHeight);
  const fw = Math.round(img.naturalWidth * fitScale);
  const fh = Math.round(img.naturalHeight * fitScale);
  ctx.drawImage(img, Math.round((outW - fw) / 2), Math.round((outH - fh) / 2), fw, fh);
  return { image: canvas.toDataURL("image/jpeg", 0.92), width: outW, height: outH };
}
