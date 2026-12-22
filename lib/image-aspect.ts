/** Requested aspect ratio for image GENERATION.
 *
 *  2026-12-22 bug: "Make a youtube thumbnail of 16:9 size" came back
 *  square because every provider call hardcoded 1024x1024 and the
 *  aspect in the prompt was never parsed. This module is the single
 *  place that turns a prompt into concrete dimensions:
 *
 *    explicit pixels   "1920x1080"          -> 1920x1080 out
 *    explicit ratio    "16:9" / "9/16"      -> 1280x720 / 720x1280
 *    named format      "youtube thumbnail"  -> 16:9
 *                      "story / reel"       -> 9:16
 *                      "square"             -> 1:1
 *                      "portrait"           -> 4:5
 *
 *  Explicit ratio/pixels always win over a named format, so
 *  "youtube thumbnail in 9:16" is vertical. `width/height` is the
 *  exact output size (the route cover-crops to it when a provider
 *  ignores dimensions and returns square); `providerWidth/Height`
 *  is what is sent upstream, capped at a 1280 long edge because
 *  several free endpoints reject larger canvases. All provider
 *  dimensions are multiples of 16, which FLUX-family models require.
 *  Pure module: safe on server and client, unit-tested in
 *  scripts/test-image-aspect.mjs.
 */

export interface RequestedAspect {
  /** e.g. "16:9" or "1920×1080" */
  label: string;
  /** width / height */
  ratio: number;
  /** exact output dimensions */
  width: number;
  height: number;
  /** dimensions sent to providers (long edge capped at 1280) */
  providerWidth: number;
  providerHeight: number;
  /** "explicit" ratio/pixels, or inferred from a named format */
  source: "explicit" | "named";
}

/** Canonical output sizes for common ratios (exact ratio, mult of 16). */
const CANONICAL: Record<string, [number, number]> = {
  "16:9": [1280, 720],
  "9:16": [720, 1280],
  "1:1": [1024, 1024],
  "4:5": [832, 1040],
  "5:4": [1040, 832],
  "3:4": [768, 1024],
  "4:3": [1024, 768],
  "3:2": [1152, 768],
  "2:3": [768, 1152],
  "21:9": [1344, 576],
  "9:21": [576, 1344],
};

const NAMED: { re: RegExp; label: string }[] = [
  // YouTube thumbnail is 16:9 (1280x720) — the reported bug.
  { re: /\b(youtube|thumbnail|landscape|wide ?screen|widescreen)\b|থাম্বনেইল|ইউটিউব|ল্যান্ডস্কেপ/i, label: "16:9" },
  { re: /\b(story|reel|tiktok|shorts|vertical)\b|স্টোরি|রিলস?/i, label: "9:16" },
  { re: /\bsquare\b|স্কয়ার/i, label: "1:1" },
  { re: /\bportrait\b|পোর্ট্রেট/i, label: "4:5" },
];

function round16(n: number): number {
  return Math.max(256, Math.round(n / 16) * 16);
}

function dimsForRatio(a: number, b: number): [number, number] {
  const key = `${a}:${b}`;
  if (CANONICAL[key]) return CANONICAL[key];
  // Generic ratio: ~1152 long edge, multiples of 16. The route's
  // final cover-crop makes the delivered ratio exact regardless.
  const ratio = a / b;
  if (ratio >= 1) return [1152, round16(1152 / ratio)];
  return [round16(1152 * ratio), 1152];
}

function makeAspect(
  label: string,
  width: number,
  height: number,
  source: RequestedAspect["source"],
): RequestedAspect {
  const long = Math.max(width, height);
  const scale = long > 1280 ? 1280 / long : 1;
  return {
    label,
    ratio: width / height,
    width,
    height,
    providerWidth: round16(width * scale),
    providerHeight: round16(height * scale),
    source,
  };
}

/**
 * Parse the aspect the user asked for, or null when they did not ask
 * (caller keeps the square 1024x1024 default for generation, and the
 * input image's own shape for edits).
 */
export function parseRequestedAspect(text: string): RequestedAspect | null {
  const t = (text || "")
    .toLowerCase()
    .replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
  if (!t.trim()) return null;

  // Explicit pixel dimensions, e.g. 1920x1080 / 1080×1350.
  const dim = t.match(/\b(\d{3,4})\s*[x×]\s*(\d{3,4})\b/);
  if (dim) {
    const w = Number(dim[1]);
    const h = Number(dim[2]);
    if (w >= 256 && h >= 256 && w <= 4096 && h <= 4096) {
      // Cap the delivered size at a 2048 long edge; providers get
      // the 1280-capped version and the route scales to exact.
      const scale = Math.max(w, h) > 2048 ? 2048 / Math.max(w, h) : 1;
      return makeAspect(
        `${w}×${h}`,
        Math.round(w * scale),
        Math.round(h * scale),
        "explicit",
      );
    }
  }

  // Explicit ratio, e.g. 16:9, 9/16, 4x5. Both sides small so times
  // of day / scores in a scene description are the only false hits,
  // and those still just set a sane canvas.
  const r = t.match(/\b(\d{1,2})\s*[:/x×]\s*(\d{1,2})\b/);
  if (r) {
    const a = Number(r[1]);
    const b = Number(r[2]);
    if (a >= 1 && b >= 1 && a <= 32 && b <= 32 && a / b >= 0.3 && a / b <= 3.2) {
      const [w, h] = dimsForRatio(a, b);
      return makeAspect(`${a}:${b}`, w, h, "explicit");
    }
  }

  const named = NAMED.find((n) => n.re.test(t));
  if (named) {
    const [a, b] = named.label.split(":").map(Number);
    const [w, h] = dimsForRatio(a, b);
    return makeAspect(named.label, w, h, "named");
  }
  return null;
}

/** Composition directive for the model, or "" when no aspect asked. */
export function aspectDirective(aspect: RequestedAspect | null): string {
  if (!aspect) return "";
  const shape =
    aspect.ratio > 1.05 ? "wide landscape" : aspect.ratio < 0.95 ? "tall vertical" : "square";
  return `Compose as a ${shape} ${aspect.label} image (${aspect.width}x${aspect.height}), subject centred with safe margins on every side, scene filling the entire frame edge to edge, no letterbox bars, no border, no frame.`;
}
