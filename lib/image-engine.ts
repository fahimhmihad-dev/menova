/**
 * Image Engine V2 core (pure, unit-testable):
 *  - edit-intent classifier (what kind of edit is this?)
 *  - per-provider prompt adapters (each upstream wants a different
 *    prompt shape/length; one generic enhanced prompt for all of
 *    them wasted quality and caused 422s)
 *  - structured provider attempt logging (latency + failure kind),
 *    admin/ai_events only — provider names never reach the UI.
 *
 * True binary masks are built client-side (components/ImageEditor)
 * and enforced server-side (lib/image-mask.ts): the mask travels
 * alongside the ORIGINAL image, never painted onto it.
 */

export type EditIntentKind =
  | "generate" | "inpaint" | "erase" | "object-remove" | "object-add"
  | "background-remove" | "background-replace" | "outpaint"
  | "text-replace" | "style-transfer" | "reference" | "enhance"
  | "general-edit";

export interface EditIntent {
  kind: EditIntentKind;
  confidence: number; // 0..1, rule strength — routing signal, not truth
  localized: boolean; // only part of the frame should change
  preserveIdentity: boolean;
  maskRecommended: boolean;
  reasons: string[];
}

const RULES: { kind: EditIntentKind; re: RegExp; localized: boolean; confidence: number }[] = [
  { kind: "background-remove", localized: false, confidence: 0.95,
    re: /remove (the )?background|background remove|transparent background|bg remove|(পেছনের|ব্যাকগ্রাউন্ড).*(সর|মুছ)|background (soriye|muche|soraw)/i },
  { kind: "outpaint", localized: false, confidence: 0.9,
    re: /\boutpaint|extend (the )?(image|scene|canvas|frame)|expand (the )?(image|canvas|frame)|wider (image|frame)|make it (16:9|9:16|1:1|4:5|wider|taller|landscape|portrait|square)\b|resize|aspect/i },
  { kind: "text-replace", localized: true, confidence: 0.9,
    re: /\b(change|replace|edit|fix|correct|update) (the )?(text|title|headline|words?|name|number|spelling)\b|text (change|replace|bodle|bodlaw)|লেখা.*(বদল|ঠিক)/i },
  { kind: "background-replace", localized: false, confidence: 0.88,
    re: /(change|replace|swap|bodle|bodlaw|bদলে).{0,30}(background|backdrop|scene|পেছনে|ব্যাকগ্রাউন্ড)|(background|ব্যাকগ্রাউন্ড).{0,20}(beach|sea|mountain|city|park|forest|sky|সমুদ্র|পাহাড়)/i },
  { kind: "erase", localized: true, confidence: 0.85,
    re: /\b(erase|remove|delete|get rid of|take out|muche|mucho|soriye daw|সরিয়ে|মুছে)\b/i },
  { kind: "object-add", localized: true, confidence: 0.8,
    re: /\b(add|put|place|insert|draw in|bosaw|bosiye|যোগ কর|বসাও)\b.{0,40}\b(on|in|to|over|beside|behind|wearing|hat|glasses|sunglasses|watch|flower|tree|car|dog|cat|person|man|woman)\b|\b(wear|wearing|poraw|poriye|পরাও)\b/i },
  { kind: "style-transfer", localized: false, confidence: 0.85,
    re: /\b(anime|cartoon|ghibli|pixar|oil painting|watercolou?r|sketch|3d render|pixel art) (style|version|look)?\b|make it (look )?(like )?(an? )?(anime|cartoon|painting|sketch)|style (change|bodle)/i },
  { kind: "reference", localized: false, confidence: 0.85,
    re: /\b(like this|same (style|person|face|character)|reference|in this style)\b|এর মতো|er moto/i },
  { kind: "enhance", localized: false, confidence: 0.8,
    re: /\b(enhance|upscale|sharpen|denoise|restore|fix (the )?(quality|blur|lighting)|make it (hd|clearer|sharper|brighter)|quality (baraw|bhalo)|ঝাপসা.*ঠিক)/i },
];

/** Classify an edit instruction. A drawn mask is the strongest
 *  signal: erase strokes => erase, markup strokes => inpaint,
 *  whatever the words say, unless the words clearly ask for a
 *  whole-frame operation (background/outpaint/style). */
export function classifyEditIntent(
  prompt: string,
  opts: { hasInputImage: boolean; maskKind?: "erase" | "markup" | "mixed" | null; hasAspect?: boolean },
): EditIntent {
  const reasons: string[] = [];
  if (!opts.hasInputImage) {
    return { kind: "generate", confidence: 1, localized: false, preserveIdentity: false, maskRecommended: false, reasons: ["no-input-image"] };
  }
  let matched: (typeof RULES)[number] | null = null;
  for (const r of RULES) if (r.re.test(prompt)) { matched = r; break; }
  if (matched) reasons.push(`rule:${matched.kind}`);
  if (opts.hasAspect && (!matched || matched.kind === "general-edit")) {
    matched = { kind: "outpaint", re: /./, localized: false, confidence: 0.9 };
    reasons.push("aspect-request");
  }
  const wholeFrame = matched && ["background-remove", "background-replace", "outpaint", "style-transfer", "reference", "enhance"].includes(matched.kind);
  if (opts.maskKind && !wholeFrame) {
    const kind: EditIntentKind = opts.maskKind === "erase" ? "erase" : "inpaint";
    reasons.push(`mask:${opts.maskKind}`);
    return {
      kind,
      confidence: 0.97,
      localized: true,
      preserveIdentity: true,
      maskRecommended: true,
      reasons,
    };
  }
  if (matched) {
    // "remove X" with a named object is object-remove, not erase:
    // erase is for marked/unspecified areas.
    let kind = matched.kind;
    if (kind === "erase" && /\b(remove|delete|erase|get rid of|take out)\s+(the\s+|that\s+|this\s+)?(?!it\b|this\b|that\b|them\b)[a-z]/i.test(prompt)) {
      kind = "object-remove";
      reasons.push("named-object");
    }
    return {
      kind,
      confidence: matched.confidence,
      localized: matched.localized,
      preserveIdentity: kind !== "style-transfer" && kind !== "reference",
      maskRecommended: matched.localized,
      reasons,
    };
  }
  reasons.push("fallback:general-edit");
  return { kind: "general-edit", confidence: 0.5, localized: true, preserveIdentity: true, maskRecommended: Boolean(opts.maskKind), reasons };
}

/** Intents where pixels outside a drawn mask must stay the original
 *  (server composite guarantee). Whole-frame intents excluded. */
export function maskCompositeApplies(kind: EditIntentKind): boolean {
  return ["inpaint", "erase", "object-remove", "object-add", "text-replace", "general-edit"].includes(kind);
}

/* ---------------- per-provider prompt adapters ---------------- */

export type ImageProviderId =
  | "nvidia-flux" | "cloudflare-flux2-edit" | "cloudflare-schnell"
  | "cloudflare-sd" | "pollinations" | "pollinations-edit"
  | "gemini-image" | "hf-flux" | "bria-rmbg";

export interface AdaptedPrompt {
  prompt: string;
  negativePrompt?: string;
  /** How the binary mask is delivered to this provider. */
  maskDelivery: "mask-field" | "second-image" | "reference-image" | "composite-only" | "none";
}

const SD_NEGATIVE = "blurry, distorted face, deformed hands, plastic skin, watermark, gibberish text, artifacts";

function cap(text: string, max: number): string {
  const t = text.replace(/\s{2,}/g, " ").trim();
  if (t.length <= max) return t;
  return t.slice(0, max).replace(/\s+\S*$/, "");
}

const MASK_WORDING: Record<AdaptedPrompt["maskDelivery"], string> = {
  "mask-field": "Edit only the masked (white) area; keep everything outside the mask pixel-identical to the original.",
  "second-image": "The second image is a binary mask of the first: white = the only area to change, black = keep pixel-identical. Do not render the mask itself in the result.",
  "reference-image": "The second input image is a binary mask: white marks the only area to change, black must stay identical to the first image. Never draw the mask or its colours in the output.",
  "composite-only": "Change only the described area; keep the rest of the image exactly as the original.",
  none: "",
};

/** Adapt the shared enhanced prompt to one provider's dialect:
 *  FLUX models want descriptive prose and ignore negatives (and
 *  NVIDIA caps at 800 chars), SD-family wants short prompt +
 *  negative, Gemini wants an explicit instruction. Mask wording
 *  matches how the mask is actually delivered to that provider. */
export function adaptPromptForProvider(
  provider: ImageProviderId,
  enhanced: string,
  ctx: { mode: "generate" | "edit"; intent: EditIntentKind; hasMask: boolean },
): AdaptedPrompt {
  const maskDelivery: AdaptedPrompt["maskDelivery"] = !ctx.hasMask
    ? "none"
    : provider === "pollinations-edit" ? "mask-field"
    : provider === "gemini-image" ? "second-image"
    : provider === "cloudflare-flux2-edit" ? "reference-image"
    : "composite-only";
  const maskNote = ctx.hasMask ? MASK_WORDING[maskDelivery] : "";
  switch (provider) {
    case "nvidia-flux":
      // 800-char upstream cap; descriptive, no negative prompt field.
      return { prompt: cap([enhanced, maskNote].filter(Boolean).join(" "), 790), maskDelivery };
    case "cloudflare-flux2-edit":
      return { prompt: cap([enhanced, maskNote].filter(Boolean).join(" "), 1500), maskDelivery };
    case "cloudflare-schnell":
      return { prompt: cap(enhanced, 1000), maskDelivery: "none" };
    case "cloudflare-sd":
      // SD img2img: long system prose dilutes the edit; keep the
      // instruction head + mask note, push quality into negative.
      return { prompt: cap([enhanced, maskNote].filter(Boolean).join(" "), 700), negativePrompt: SD_NEGATIVE, maskDelivery };
    case "pollinations":
      return { prompt: cap(enhanced, 1200), maskDelivery: "none" };
    case "pollinations-edit":
      return { prompt: cap([enhanced, maskNote].filter(Boolean).join(" "), 1200), maskDelivery };
    case "gemini-image":
      return {
        prompt: cap(
          `Edit the first image as instructed. ${enhanced} ${maskNote} Return only the edited image, same framing unless asked otherwise.`,
          2000,
        ),
        maskDelivery,
      };
    case "hf-flux":
      return { prompt: cap(enhanced, 1000), maskDelivery: "none" };
    case "bria-rmbg":
      return { prompt: "", maskDelivery: "none" };
  }
}

/* ---------------- provider attempt logging ---------------- */

export type FailureKind =
  | "ok" | "auth" | "quota" | "rate-limit" | "safety" | "timeout"
  | "eol" | "bad-image" | "no-image" | "qc" | "upstream" | "exception" | "config";

export interface ProviderAttempt {
  provider: ImageProviderId | string;
  model: string;
  operation: "generate" | "edit" | "background-remove";
  ok: boolean;
  status: string;
  latencyMs: number;
  failureKind: FailureKind;
  detail?: string;
}

export function classifyFailure(status: unknown, detail = ""): FailureKind {
  const s = String(status);
  const d = `${s} ${detail}`.toLowerCase();
  if (/flagged|safety|nsfw|content[_ -]?(filter|policy|moderation)|moderation|inappropriate|nudity|explicit/.test(d)) return "safety";
  if (/timeout|timed out|abort/.test(d)) return "timeout";
  if (s === "401" || s === "403" || /unauthor|forbidden|invalid api key/.test(d)) return "auth";
  if (s === "402" || /quota|insufficient|payment|credits?/.test(d)) return "quota";
  if (s === "429" || /rate.?limit|too many/.test(d)) return "rate-limit";
  if (s === "410" || /\beol\b|deprecated|retired/.test(d)) return "eol";
  if (/no-token|no-key|not configured|missing/.test(d)) return "config";
  if (s === "no-image" || s === "no-url") return "no-image";
  if (s === "bad-image" || s === "oversize" || s === "busy-placeholder") return "bad-image";
  if (s === "qc") return "qc";
  if (s === "exception") return "exception";
  return "upstream";
}

/** Compact one-line attempt summary for ai_events (admin only). */
export function formatAttempts(attempts: ProviderAttempt[]): string {
  return attempts
    .map((a) => `${a.provider}/${a.model} ${a.ok ? "ok" : a.failureKind + ":" + a.status} ${a.latencyMs}ms`)
    .join(" | ");
}

export function engineLogLine(args: {
  intent: EditIntent;
  maskCoverage: number | null;
  maskComposited: boolean;
  attempts: ProviderAttempt[];
}): string {
  const mask = args.maskCoverage === null
    ? "mask:none"
    : `mask:${Math.round(args.maskCoverage * 100)}%${args.maskComposited ? "+composite" : ""}`;
  return `engine:v2 intent:${args.intent.kind}(${args.intent.confidence}) ${mask} attempts:[${formatAttempts(args.attempts)}]`;
}
