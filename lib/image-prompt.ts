import { imageSystemPrompt } from "./image-system";
import { aspectDirective, type RequestedAspect } from "./image-aspect";

export type ImageStyle =
  | "diagram" | "logo" | "poster" | "product" | "anime" | "cartoon"
  | "architecture" | "landscape" | "fashion" | "food" | "animal"
  | "abstract" | "portrait" | "photo";

const RULES: [ImageStyle, RegExp][] = [
  ["diagram", /\b(graph|chart|diagram|plot|equation|formula|function|geometry|geometric|flowchart|mind ?map|scatter|histogram|coordinate|axis|axes|parabola|hyperbola|ellipse|integral|derivative|trigonometr\w*|algebra|calculus)\b|sin\s*\(?\s*x|cos\s*\(?\s*x|tan\s*\(?\s*x|y\s*=|f\s*\(\s*x\s*\)|x\^2|√|π/i],
  ["logo", /\b(logo|icon|favicon|app icon|brand mark|wordmark)\b/i],
  ["poster", /poster|banner|flyer|thumbnail|book cover|advertis\w*|ad creative|social media post|facebook post|text (image|design|poster)/i],
  ["anime", /\b(anime|manga|ghibli|chibi)\b/i],
  ["cartoon", /cartoon|illustrat\w*|pixel art|watercolou?r|sketch|drawing|painting|vector art|emoji|sticker|3d render|pixar/i],
  ["product", /\b(product|packshot|ecommerce|e-commerce|gadget|bottle|watch|shoes?|handbag|perfume|headphones?|smartphone|packaging)\b/i],
  ["architecture", /\b(architecture|architectural|building|house|villa|interior|room design|office design|mosque|bridge|skyscraper|floor plan)\b/i],
  ["food", /\b(food|burger|pizza|biryani|rice dish|curry|cake|dessert|coffee cup|restaurant dish|meal|breakfast|lunch|dinner plate)\b/i],
  ["animal", /\b(dog|cat|bird|horse|lion|tiger|elephant|snake|owl|fish|rabbit|panda|animal|wildlife|pet|kukur|kutta|biral|pakhi|ghora|bagh|hati|sap|mach|chagol|goru|murgi|singho|horin|bandor)\b|কুকুর|বিড়াল|পাখি|ঘোড়া|বাঘ|হাতি|সাপ|মাছ/i],
  ["fashion", /\b(fashion|outfit|dress|saree|hijab style|model wearing|clothing|streetwear|runway)\b/i],
  ["landscape", /\b(landscape|mountain|beach|forest|sunset|sunrise|village|cityscape|nature scene|waterfall|lake|river|skyline)\b/i],
  ["abstract", /\b(abstract|geometric art|gradient art|wallpaper|background texture|pattern design)\b/i],
  ["portrait", /\b(portrait|man|woman|boy|girl|person|people|face|selfie|human|male|female|manush|meye|chele|mohila|purush)\b|মানুষ|মেয়ে|ছেলে|মহিলা|পুরুষ/i],
];

export function classifyImagePrompt(prompt: string): ImageStyle {
  for (const [style, re] of RULES) if (re.test(prompt)) return style;
  return "photo";
}

const DIRECTIVES: Record<ImageStyle, string> = {
  diagram: "clean educational diagram, textbook style, plain white background, crisp black axes with arrowheads, clearly labelled axes and tick marks, light grey gridlines, one smooth accurate curve/shape in a bold colour, correct mathematical labels and title in clean readable typography, flat 2D vector illustration, lots of white space, no people, no faces, no photorealistic elements, no 3D, no scenery, no watermark, no blur",
  logo: "flat vector logo design, single centred symbol, clean geometric shapes, bold simple silhouette, plain solid background, scalable brand identity, accurate readable text only if requested, no mockup, no photograph, no people, no 3D, no gradients unless requested, no watermark",
  poster: "professional poster/thumbnail design by an expert graphic designer, strong visual hierarchy, bold balanced composition, vibrant but tasteful colours, print-ready quality, no distorted letters, no watermark, no play button, no video-player UI overlay, no logo",
  product: "professional product photography, studio lighting with soft natural shadows, realistic materials and reflections, clean premium background, sharp commercial advertising quality, accurate label text, no people unless requested, no distorted packaging, no watermark",
  anime: "high-quality anime illustration, clean cel shading, expressive character design, detailed background art, vibrant colours, sharp linework, no photorealism, no 3D render, no watermark",
  cartoon: "professional cartoon/illustration art, clean shapes, expressive characters, rich colours, sharp linework, polished digital art, no photorealism, no watermark",
  architecture: "architectural photography/visualization, correct perspective and proportions, realistic materials, natural daylight, clean composition, straight vertical lines, no distorted buildings, no watermark",
  landscape: "breathtaking landscape photography, natural lighting, rich atmospheric depth, true-to-life colours, sharp detail from foreground to horizon, no people unless requested, no watermark",
  fashion: "professional fashion photography, stylish outfit clearly visible, natural pose, accurate anatomy and hands, realistic fabric texture, editorial lighting, no plastic skin, no distorted hands, no watermark",
  food: "professional food photography, appetizing fresh ingredients, natural window light, realistic textures and steam where suitable, styled plating, shallow depth of field, no people, no text, no watermark",
  animal: "candid natural photograph, the whole animal fully visible in its natural environment with space around it, relaxed natural pose and expression, soft natural daylight, shot on a DSLR with a 35mm lens at a natural distance, true-to-life colours, realistic fur/feather texture, accurate animal anatomy and proportions, no extreme close-up, no giant head filling the frame, no studio portrait, no plain studio backdrop, no glossy AI look, no oversaturated colours, no distorted limbs or proportions, no humans unless requested, no watermark",
  abstract: "premium abstract art, balanced composition, harmonious colour palette, clean shapes and gradients, high detail, no text, no people, no watermark",
  portrait: "candid natural photograph of a real person in a real everyday environment, relaxed natural pose and expression, full subject visible with surroundings, soft natural daylight, shot on a DSLR with a 35mm lens at a natural distance, true-to-life colours, realistic skin texture with natural imperfections, accurate anatomy, hands and proportions, no extreme close-up, no studio portrait, no plain studio backdrop, no glossy AI look, no plastic or airbrushed skin, no distorted face, hands or proportions, no watermark",
  photo: "candid natural photograph, full subject visible in its real environment with space around it, soft natural daylight, shot on a DSLR with a 35mm lens at a natural distance, true-to-life colours, realistic textures, accurate proportions, looks like an unedited real photo, no extreme close-up unless requested, no studio portrait look, no glossy AI look, no oversaturated colours, no distorted proportions, no artifacts, no watermark",
};

/**
 * The ONLY text a poster/thumbnail may render: words the user gave
 * verbatim, in quotes or after title:/text:/saying. A topic is not a
 * title ("thumbnail on Srimangal tour" gives no title), and with no
 * exact text the model must render NO text at all — otherwise it
 * invents gibberish lettering (2026-12-22: "Make T-aoufunme").
 */
export function extractExactText(prompt: string): string | null {
  const quoted = prompt.match(/["“]([^"”]{2,80})["”]/) || prompt.match(/'([^']{2,80})'/);
  if (quoted) return quoted[1].trim();
  const labelled = prompt.match(
    /\b(?:title|headline|text|words?|saying|says|written)\s*(?:is|:|=|-)?\s+(.+)$/i,
  );
  if (labelled) {
    const text = labelled[1]
      .replace(/\b(?:in|of|at)?\s*\d{1,2}\s*[:/x×]\s*\d{1,2}\b.*$/i, "")
      .replace(/\b(?:in|of)?\s*\d{3,4}\s*[x×]\s*\d{3,4}\b.*$/i, "")
      .replace(/[.\s]+$/, "")
      .trim();
    if (/^(image|design|poster|thumbnail|banner|photo|picture)$/i.test(text)) return null;
    if (text.length >= 2 && text.length <= 80) return text;
  }
  return null;
}

function textDirective(prompt: string, style: ImageStyle): string {
  if (style !== "poster") return "";
  const exact = extractExactText(prompt);
  if (exact) {
    return `Render ONLY this exact text, large, bold and spelled character-for-character: "${exact}". No other words, letters, numbers, subtitles, captions or logos anywhere in the image.`;
  }
  return "Render absolutely no text: no words, letters, numbers, captions, subtitles, signs or logos anywhere in the image. Leave clean empty space where a title can be added later.";
}

/** Aspect/size phrases are geometry, not scene content. Leaving
 *  "16:9 size" in the prompt makes models paint it as gibberish
 *  text, so strip it and state the composition separately. */
function stripAspectPhrases(prompt: string): string {
  return prompt
    .replace(/\b(?:in|of|at|with)?\s*\d{1,2}\s*[:/x×]\s*\d{1,2}\s*(?:aspect(?:\s*ratio)?|ratio|size)?\b/gi, " ")
    .replace(/\b(?:in|of|at)?\s*\d{3,4}\s*[x×]\s*\d{3,4}\s*(?:px|pixels?|size)?\b/gi, " ")
    .replace(/\b(?:aspect\s*ratio|size)\b/gi, " ")
    .replace(/\bexactly\s+(?=[,.])/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.])/g, "$1")
    .trim();
}

export function enhanceImagePrompt(
  prompt: string,
  isEdit = false,
  mode?: "generate" | "edit" | "reference",
  aspect?: RequestedAspect | null,
): string {
  const system = imageSystemPrompt(mode ?? (isEdit ? "edit" : "generate"));
  const shape = aspectDirective(aspect ?? null);
  if (isEdit) {
    const base = aspect ? stripAspectPhrases(prompt) : prompt;
    // Aspect/size on an existing image = AI outpaint/regeneration to
    // that exact size filling the frame. Never a blurred border,
    // letterbox, padding or plain crop (user correction 2026-12-22).
    const outpaint = aspect
      ? "Outpaint/regenerate the image to the new size: extend and continue the existing scene naturally so it fills the entire frame edge to edge, with no blurred border, no letterbox bars, no padding, no frame and no empty margins. Keep the same subject, people, composition, colours and style; preserve any existing text exactly as written, spelled correctly, and add no new or gibberish text."
      : "";
    return [base + ".", outpaint, shape, system].filter(Boolean).join(" ");
  }
  const style = classifyImagePrompt(prompt);
  const clean = aspect ? stripAspectPhrases(prompt) : prompt;
  const text = textDirective(prompt, style);
  // Respect an explicit close-up/headshot/studio/macro request instead of
  // fighting it with the default candid wide-scene directives.
  if ((style === "photo" || style === "animal" || style === "portrait") &&
      /\b(close[- ]?up|headshot|studio|macro|passport photo|face only)\b/i.test(prompt)) {
    return [`${clean}.`, shape, system, "Natural realistic photograph, soft natural lighting, true-to-life colours, realistic textures, accurate anatomy and proportions, no glossy AI look, no plastic skin, no distorted face, hands or proportions, no watermark"]
      .filter(Boolean).join(" ");
  }
  return [`${clean}, ${DIRECTIVES[style]}.`, text, shape, system].filter(Boolean).join(" ");
}
