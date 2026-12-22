import { register } from "node:module";
register("./ts-resolver.mjs", import.meta.url);
const { parseRequestedAspect, aspectDirective } = await import("../lib/image-aspect.ts");
const { enhanceImagePrompt, extractExactText } = await import("../lib/image-prompt.ts");
let fail = 0;
const eq = (got, exp, name) => {
  if (JSON.stringify(got) !== JSON.stringify(exp)) { console.log("FAIL", name, "exp", exp, "got", got); fail++; }
};
// [prompt, label, width, height]
const cases = [
  ["Make a youtube thumbnail of 16:9 size", "16:9", 1280, 720],
  ["make a youtube thumbnail on srimangal tour", "16:9", 1280, 720],
  ["youtube thumbnail", "16:9", 1280, 720],
  ["ইউটিউব থাম্বনেইল বানাও", "16:9", 1280, 720],
  ["১৬:৯ ছবি বানাও", "16:9", 1280, 720],
  ["a dog in 9:16", "9:16", 720, 1280],
  ["instagram story of a cat", "9:16", 720, 1280],
  ["reel cover vertical", "9:16", 720, 1280],
  ["square logo", "1:1", 1024, 1024],
  ["portrait photo 4:5", "4:5", 832, 1040],
  ["portrait of a man", "4:5", 832, 1040],
  ["landscape wallpaper", "16:9", 1280, 720],
  ["image 1920x1080", "1920×1080", 1920, 1080],
  ["image 1080x1350", "1080×1350", 1080, 1350],
  ["youtube thumbnail in 9:16", "9:16", 720, 1280], // explicit beats named
  ["wide banner 21:9", "21:9", 1344, 576],
  ["photo 3:2", "3:2", 1152, 768],
];
for (const [p, label, w, h] of cases) {
  const a = parseRequestedAspect(p);
  eq(a && [a.label, a.width, a.height], [label, w, h], p);
  if (a && (a.providerWidth % 16 || a.providerHeight % 16)) { console.log("FAIL mult16", p, a); fail++; }
  if (a && Math.max(a.providerWidth, a.providerHeight) > 1280) { console.log("FAIL provider cap", p, a); fail++; }
}
for (const p of ["a red car on road", "create an image of a dog", "", "pagla kutta"]) {
  eq(parseRequestedAspect(p), null, `null: ${p}`);
}
const big = parseRequestedAspect("image 1920x1080");
eq([big.providerWidth, big.providerHeight], [1280, 720], "1920 provider cap");
if (!/wide landscape 16:9/.test(aspectDirective(parseRequestedAspect("16:9")))) { console.log("FAIL directive"); fail++; }

// Thumbnail text: exact title only, otherwise NO text (anti-gibberish)
eq(extractExactText('thumbnail title "Srimangal Tour"'), "Srimangal Tour", "quoted title");
eq(extractExactText("poster with text Eid Sale 50% off"), "Eid Sale 50% off", "labelled text");
eq(extractExactText("make a youtube thumbnail on srimangal tour"), null, "topic is not title");
eq(extractExactText("Make a youtube thumbnail of 16:9 size"), null, "no title");
const noTitle = enhanceImagePrompt("Make a youtube thumbnail of 16:9 size", false, "generate", parseRequestedAspect("Make a youtube thumbnail of 16:9 size"));
if (!/absolutely no text/.test(noTitle)) { console.log("FAIL no-text directive", noTitle); fail++; }
if (/16:9 size/.test(noTitle)) { console.log("FAIL aspect phrase leaked", noTitle); fail++; }
if (!/wide landscape 16:9 image \(1280x720\)/.test(noTitle)) { console.log("FAIL aspect directive in prompt", noTitle); fail++; }
if (!/no play button/.test(noTitle)) { console.log("FAIL play button", noTitle); fail++; }
const titled = enhanceImagePrompt('youtube thumbnail title "Srimangal Tour" 16:9', false, "generate", parseRequestedAspect("16:9"));
if (!/ONLY this exact text.*Srimangal Tour/.test(titled) || /absolutely no text/.test(titled)) {
  console.log("FAIL exact title directive", titled); fail++;
}
console.log(fail ? `${fail} failures` : "image-aspect + thumbnail-text tests pass");
process.exit(fail ? 1 : 0);
