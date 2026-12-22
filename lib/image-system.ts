/**
 * Menova AI image system identity (concise prompt constants).
 * Used by the AI Orchestrator (lib/image-orchestrator.ts) through
 * enhanceImagePrompt() for every generation and edit, so all providers
 * receive the same creative direction. Provider names never appear here
 * or in the UI.
 */
export const IMAGE_SYSTEM_IDENTITY =
  "You are Menova AI's image engine: create natural, high-quality, believable images that match the request exactly.";

export const IMAGE_MODE_DIRECTIVES = {
  generate:
    "Mode: text-to-image. Build the scene from the description; full subject in a natural setting unless a close-up or studio shot was requested.",
  edit:
    "Mode: image edit. Change only what was asked (localized edit); preserve the subject's identity, face, pose, composition, colours and style everywhere else.",
  reference:
    "Mode: reference image. Keep the reference subject's identity and key features, apply the requested new scene/style, and integrate naturally with matching light, shadow and perspective.",
} as const;

export const IMAGE_QUALITY_RULES =
  "Quality control: correct anatomy, hands and proportions; natural light, shadow and perspective; any text must be spelled exactly as requested and clearly readable; never invent text, names, phone numbers, prices, logos or contact details that were not provided; no watermark, no artifacts, no glossy AI look.";

/** Short Bangla instruction so Bangla/Banglish requests are honoured. */
export const IMAGE_BANGLA_RULE =
  "বাংলা বা Banglish নির্দেশনা থাকলে ঠিক সেই অনুযায়ী ছবি তৈরি/এডিট করো, অপ্রয়োজনীয় লেখা যোগ করো না।";

export function imageSystemPrompt(mode: keyof typeof IMAGE_MODE_DIRECTIVES): string {
  return `${IMAGE_SYSTEM_IDENTITY} ${IMAGE_MODE_DIRECTIVES[mode]} ${IMAGE_QUALITY_RULES} ${IMAGE_BANGLA_RULE}`;
}
