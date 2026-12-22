import { register } from "node:module";
register("./ts-resolver.mjs", import.meta.url);
const { parseResizeRequest, outpaintInstruction } = await import("../lib/image-resize.ts");
let fail = 0;
const yes = [
  ["16:9", "16:9"], ["resize to 16:9", "16:9"], ["make it 9:16", "9:16"],
  ["Resize image: 4:5", "4:5"], ["1:1 koro", "1:1"], ["ছবিটা 16:9 করো", "16:9"],
  ["১৬:৯", "16:9"], ["1920x1080", "1920×1080"], ["16x9", "16:9"],
  ["youtube thumbnail size", "16:9"], ["resize to square", "1:1"],
  ["please change aspect ratio to 3:4", "3:4"], ["16:9 1920px", "16:9"],
];
for (const [p, label] of yes) {
  const got = parseResizeRequest(p);
  if (!got || got.label !== label) { console.log("RESIZE FAIL", p, label, got); fail++; }
}
const no = [
  "make background beach 16:9", "make a youtube thumbnail of a cat",
  "remove the background", "make his shirt torn", "what is 16:9?",
  "create an image of a dog in 16:9", "add text Sale 16:9", "",
];
for (const p of no) {
  const got = parseResizeRequest(p);
  if (got) { console.log("RESIZE FALSE POSITIVE", p, got); fail++; }
}
const sized = parseResizeRequest("16:9 1920px");
if (!sized || sized.size !== 1920) { console.log("SIZE FAIL", sized); fail++; }
// Aspect on existing image = AI outpaint exact size, no border/pad
const outCases = [
  ["16:9", /exactly 1280x720 \(16:9\)/],
  ["resize to 9:16", /exactly 720x1280 \(9:16\)/],
  ["1920x1080", /exactly 1920x1080/],
  ["16:9 1920px", /exactly 1920x1080 \(16:9\)/],
  ["ছবিটা 16:9 করো", /exactly 1280x720/],
];
for (const [p, re] of outCases) {
  const ins = outpaintInstruction(parseResizeRequest(p), p);
  if (!re.test(ins) || !/No blurred border, no letterbox/.test(ins) || !/fills the entire frame/.test(ins)) {
    console.log("OUTPAINT FAIL", p, ins); fail++;
  }
}
console.log(fail ? `${fail} failures` : "image-resize/outpaint tests pass");
process.exit(fail ? 1 : 0);
