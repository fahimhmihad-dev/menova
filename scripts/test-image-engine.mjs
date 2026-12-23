import { register } from "node:module";
register("./ts-resolver.mjs", import.meta.url);
const sharp = (await import("sharp")).default;
const { classifyEditIntent, adaptPromptForProvider, classifyFailure, formatAttempts, engineLogLine, maskCompositeApplies } =
  await import("../lib/image-engine.ts");
const { maskStats, maskPngAt, compositeOutsideMask } = await import("../lib/image-mask.ts");

let fail = 0;
const check = (name, cond, extra = "") => { if (!cond) { console.log("FAIL", name, extra); fail++; } };

/* ---- edit-intent classifier ---- */
const intentCases = [
  ["a dog in a park", { hasInputImage: false }, "generate"],
  ["remove the background", { hasInputImage: true }, "background-remove"],
  ["ব্যাকগ্রাউন্ড সরাও", { hasInputImage: true }, "background-remove"],
  ["change the background to a beach", { hasInputImage: true }, "background-replace"],
  ["remove the person on the left", { hasInputImage: true }, "object-remove"],
  ["erase this", { hasInputImage: true }, "erase"],
  ["add sunglasses on him", { hasInputImage: true }, "object-add"],
  ["change the text to Eid Sale", { hasInputImage: true }, "text-replace"],
  ["make it anime style", { hasInputImage: true }, "style-transfer"],
  ["enhance quality, make it HD", { hasInputImage: true }, "enhance"],
  ["make his shirt torn", { hasInputImage: true }, "general-edit"],
  // drawn mask is the strongest signal
  ["make it red", { hasInputImage: true, maskKind: "markup" }, "inpaint"],
  ["", { hasInputImage: true, maskKind: "erase" }, "erase"],
  ["fix this area", { hasInputImage: true, maskKind: "mixed" }, "inpaint"],
  // whole-frame words beat a mask
  ["remove the background", { hasInputImage: true, maskKind: "markup" }, "background-remove"],
  ["16:9", { hasInputImage: true, hasAspect: true }, "outpaint"],
];
for (const [prompt, opts, exp] of intentCases) {
  const got = classifyEditIntent(prompt, opts);
  check(`intent ${prompt}`, got.kind === exp, `exp ${exp} got ${got.kind}`);
}
check("inpaint localized+preserve", (() => { const i = classifyEditIntent("x", { hasInputImage: true, maskKind: "markup" }); return i.localized && i.preserveIdentity && i.maskRecommended; })());
check("composite applies inpaint/erase, not bg/outpaint",
  maskCompositeApplies("inpaint") && maskCompositeApplies("erase") &&
  !maskCompositeApplies("background-remove") && !maskCompositeApplies("outpaint") && !maskCompositeApplies("generate"));

/* ---- per-provider prompt adapters ---- */
const long = "word ".repeat(400);
const nv = adaptPromptForProvider("nvidia-flux", long, { mode: "generate", intent: "generate", hasMask: false });
check("nvidia cap 790", nv.prompt.length <= 790 && !nv.negativePrompt);
const sd = adaptPromptForProvider("cloudflare-sd", long, { mode: "edit", intent: "inpaint", hasMask: true });
check("sd negative + cap + composite-only", Boolean(sd.negativePrompt) && sd.prompt.length <= 700 && sd.maskDelivery === "composite-only");
const cf = adaptPromptForProvider("cloudflare-flux2-edit", "make it red", { mode: "edit", intent: "inpaint", hasMask: true });
check("cf mask reference-image wording", cf.maskDelivery === "reference-image" && /binary mask/.test(cf.prompt) && /white marks/.test(cf.prompt));
const gem = adaptPromptForProvider("gemini-image", "make it red", { mode: "edit", intent: "inpaint", hasMask: true });
check("gemini second-image wording", gem.maskDelivery === "second-image" && /second image is a binary mask/.test(gem.prompt));
const pol = adaptPromptForProvider("pollinations-edit", "make it red", { mode: "edit", intent: "erase", hasMask: true });
check("pollinations mask-field wording", pol.maskDelivery === "mask-field" && /masked \(white\) area/.test(pol.prompt));
const noMask = adaptPromptForProvider("gemini-image", "make it red", { mode: "edit", intent: "general-edit", hasMask: false });
check("no mask wording without mask", noMask.maskDelivery === "none" && !/binary mask/.test(noMask.prompt));

/* ---- provider logging: failure kinds + format ---- */
check("failure kinds",
  classifyFailure(403) === "auth" && classifyFailure(402) === "quota" &&
  classifyFailure(429) === "rate-limit" && classifyFailure(410) === "eol" &&
  classifyFailure("exception", "The operation timed out") === "timeout" &&
  classifyFailure(400, "flagged by safety filter") === "safety" &&
  classifyFailure("no-image") === "no-image" && classifyFailure("no-token") === "config");
const line = engineLogLine({
  intent: classifyEditIntent("x", { hasInputImage: true, maskKind: "erase" }),
  maskCoverage: 0.123, maskComposited: true,
  attempts: [
    { provider: "cloudflare-flux2-edit", model: "flux-2-klein-4b", operation: "edit", ok: false, status: "500", latencyMs: 1200, failureKind: "upstream" },
    { provider: "gemini-image", model: "gemini-2.5-flash-image", operation: "edit", ok: true, status: "200", latencyMs: 3400, failureKind: "ok" },
  ],
});
check("engine log line", /engine:v2 intent:erase/.test(line) && /mask:12%\+composite/.test(line) &&
  /cloudflare-flux2-edit\/flux-2-klein-4b upstream:500 1200ms/.test(line) && /gemini-image\/.* ok 3400ms/.test(line), line);
check("formatAttempts empty", formatAttempts([]) === "");

/* ---- true binary mask: stats + composite guarantee ---- */
const W = 200, H = 200;
const solid = (r, g, b) => sharp({ create: { width: W, height: H, channels: 3, background: { r, g, b } } }).png().toBuffer();
const original = await solid(200, 30, 30); // red original
const edited = await solid(30, 30, 220);   // provider repainted everything blue
// mask: white square in the centre quarter
const maskRaw = Buffer.alloc(W * H, 0);
for (let y = 50; y < 150; y++) for (let x = 50; x < 150; x++) maskRaw[y * W + x] = 255;
const mask = await sharp(maskRaw, { raw: { width: W, height: H, channels: 1 } }).png().toBuffer();

const stats = await maskStats(mask);
check("mask stats coverage 25%", stats.valid && Math.abs(stats.coverage - 0.25) < 0.01, JSON.stringify(stats));
check("empty mask rejected", !(await maskStats(await solid(0, 0, 0))).valid);
check("full mask rejected", !(await maskStats(await solid(255, 255, 255))).valid);
const resizedMask = await maskPngAt(mask, 100, 50);
const rmMeta = await sharp(resizedMask).metadata();
check("maskPngAt dims", rmMeta.width === 100 && rmMeta.height === 50);

const out = await compositeOutsideMask(original, edited, mask);
const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
const px = (x, y) => { const i = (y * info.width + x) * info.channels; return [data[i], data[i + 1], data[i + 2]]; };
const corner = px(5, 5), centre = px(100, 100);
check("outside mask = original red", corner[0] > 170 && corner[2] < 80, corner.join(","));
check("inside mask = edited blue", centre[2] > 170 && centre[0] < 80, centre.join(","));
check("composite keeps original dims", info.width === W && info.height === H);

console.log(fail ? `${fail} failures` : "all image-engine V2 checks passed");
process.exit(fail ? 1 : 0);
