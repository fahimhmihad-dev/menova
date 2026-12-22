import { imageSystemPrompt } from "./image-system";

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
  poster: "professional poster design by an expert graphic designer, strong visual hierarchy, bold balanced composition, exact accurate spelled readable text, crisp typography, vibrant but tasteful colours, print-ready quality, no distorted letters, no watermark",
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

export function enhanceImagePrompt(prompt: string, isEdit = false, mode?: "generate" | "edit" | "reference"): string {
  const system = imageSystemPrompt(mode ?? (isEdit ? "edit" : "generate"));
  if (isEdit) {
    return `${prompt}. ${system}`;
  }
  const style = classifyImagePrompt(prompt);
  // Respect an explicit close-up/headshot/studio/macro request instead of
  // fighting it with the default candid wide-scene directives.
  if ((style === "photo" || style === "animal" || style === "portrait") &&
      /\b(close[- ]?up|headshot|studio|macro|passport photo|face only)\b/i.test(prompt)) {
    return `${prompt}. ${system} Natural realistic photograph, soft natural lighting, true-to-life colours, realistic textures, accurate anatomy and proportions, no glossy AI look, no plastic skin, no distorted face, hands or proportions, no watermark`;
  }
  return `${prompt}, ${DIRECTIVES[style]}. ${system}`;
}
