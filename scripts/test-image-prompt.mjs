import { register } from "node:module";
register("./ts-resolver.mjs", import.meta.url);
const { classifyImagePrompt, enhanceImagePrompt } = await import("../lib/image-prompt.ts");
const { planImageRequest, qualityControlImage } = await import("../lib/image-orchestrator.ts");
const { isAttachedImageEditRequest, needsEnglishTranslation, translateBanglaInstruction } = await import("../lib/image-intent.ts");
const cases = [
 ["graph of sinx","diagram"],["draw y = x^2 parabola","diagram"],["bar chart of sales","diagram"],
 ["logo for a coffee shop","logo"],["app icon for fitness","logo"],
 ["poster with text Eid Sale 50% off","poster"],["facebook post banner","poster"],
 ["product photo of perfume bottle","product"],["headphones product shot","product"],
 ["anime girl in Tokyo","anime"],["cartoon cat sticker","cartoon"],
 ["modern house architecture","architecture"],["interior room design","architecture"],
 ["mountain landscape sunset","landscape"],["beach at sunrise","landscape"],
 ["fashion model wearing saree","fashion"],["streetwear outfit","fashion"],
 ["biryani food plate","food"],["burger meal","food"],
 ["a golden dog","animal"],["owl in forest","animal"],
 ["abstract gradient wallpaper","abstract"],
 ["portrait of a man","portrait"],["a woman smiling","portrait"],
 ["a red car on road","photo"],
];
let fail=0;
for (const [p,exp] of cases){ const got=classifyImagePrompt(p); if(got!==exp){console.log("FAIL",p,exp,got);fail++;} }
const checks=[
 ["graph of sinx",/white background/,/photorealistic professional/],
 ["logo for shop",/flat vector/,/photorealistic/],
 ["anime girl",/anime/,/photorealistic professional/],
 ["poster text Sale",/ONLY this exact text.*"Sale"/,/absolutely no text/],
 ["create a image of a dog",/candid natural photograph.*whole animal fully visible.*35mm.*no extreme close-up.*no glossy AI look/,/studio portrait photography|professional wildlife/],
 ["a woman smiling in a park",/candid natural photograph.*35mm.*no studio portrait/,/shallow depth of field, ultra detailed/],
 ["a red car on road",/candid natural photograph.*full subject visible.*35mm/,/ultra detailed/],
 ["product photo of perfume bottle",/studio lighting/,/candid natural/],
 ["close-up portrait of a man",/[Nn]atural realistic photograph/,/no extreme close-up/],
];
for(const [p,yes,no] of checks){const e=enhanceImagePrompt(p); if(!yes.test(e)||(no&&no.test(e))){console.log("ENH FAIL",p,e);fail++;}}
const plans=[
 ["create a image of a dog",false,"generate","animal","english"],
 ["ekta kukur er chobi banaw",false,"generate","animal","banglish"],
 ["একটা কুকুরের ছবি বানাও",false,"generate","animal","bangla"],
 ["change the background to a beach",true,"edit",null,"english"],
 ["make it like this style",true,"reference",null,"english"],
 ["remove the background",true,"background-remove",null,"english"],
];
for(const [p,img,intent,style,lang] of plans){const pl=planImageRequest(p,img);
  if(pl.intent!==intent||(style&&pl.style!==style)||pl.language!==lang){console.log("PLAN FAIL",p,pl);fail++;}}
const sys=enhanceImagePrompt("a dog");
if(!/Menova AI's image engine/.test(sys)||!/never invent text/.test(sys)||!/বাংলা/.test(sys)){console.log("SYSTEM FAIL",sys);fail++;}
const qcBad=await qualityControlImage(Buffer.from("not an image"));
if(qcBad.ok){console.log("QC FAIL bad accepted");fail++;}
// Bangla/Banglish attached-image edit routing + translation (2026-12-22 bug)
const editCases=[
 ["ছেঁড়া শার্ট বানাও ওর গায়ের",true],["ব্যাকগ্রাউন্ড বদলে সমুদ্র সৈকত বানাও",true],
 ["ব্যাকগ্রাউন্ড সরাও",true],["chera shirt banaw or gaye",true],
 ["pichoner background bodle beach banaw",true],["background soriye daw",true],
 ["make his shirt torn",true],["change the background to a beach",true],
 ["এই ছবিতে কে আছে?",false],["ei chobi niye caption likho",false],
 ["What is in this image?",false],["hello",false],["ছবিটা বর্ণনা করো",false],
];
for(const [p,exp] of editCases){ const got=isAttachedImageEditRequest(p);
  if(got!==exp){console.log("EDIT INTENT FAIL",p,exp,got);fail++;} }
const trCases=[
 ["ছেঁড়া শার্ট বানাও ওর গায়ের",/torn ripped shirt/],
 ["ব্যাকগ্রাউন্ড বদলে সমুদ্র সৈকত বানাও",/change the background to.*beach/],
 ["ব্যাকগ্রাউন্ড সরাও",/remove the background, transparent background/],
 ["chera shirt banaw or gaye",/torn ripped shirt/],
 ["background soriye daw",/remove the background, transparent background/],
];
for(const [p,re] of trCases){ const got=translateBanglaInstruction(p);
  if(!re.test(got)||/[\u0980-\u09FF]/.test(got)){console.log("TRANSLATE FAIL",p,"=>",got);fail++;} }
if(!needsEnglishTranslation("ছেঁড়া শার্ট বানাও")||!needsEnglishTranslation("chera shirt banaw")||needsEnglishTranslation("make his shirt torn")){
  console.log("NEEDS TRANSLATION FAIL");fail++; }
// Banglish generation prompts with no verb (2026-12-22 "Pagla kutta"
// gave an old man because kutta/pagla were not Banglish markers,
// while Bangla-script "পাগলা কুকুর" translated and gave a dog)
const banglishCases=[
 ["Pagla kutta",/crazy dog/],["pagla kukur",/crazy dog/],
 ["ekta boro biral",/big cat/],["lal ghora",/red horse/],
 ["sundor meye",/beautiful girl/],["pahar er upore bari",/mountains.*house|house.*mountains/],
 ["kuttar chobi banaw",/dog.*image.*make|dog/],
];
for(const [p,re] of banglishCases){
  if(!needsEnglishTranslation(p)){console.log("BANGLISH DETECT FAIL",p);fail++;}
  const got=translateBanglaInstruction(p);
  if(!re.test(got)){console.log("BANGLISH TRANSLATE FAIL",p,"=>",got);fail++;}
}
if(needsEnglishTranslation("a crazy dog running in a park")||needsEnglishTranslation("portrait of an old man")){
  console.log("ENGLISH FALSE POSITIVE FAIL");fail++; }
const paglaPlan=planImageRequest("Pagla kutta",false);
if(paglaPlan.language!=="banglish"||paglaPlan.style!=="animal"){console.log("PAGLA PLAN FAIL",paglaPlan);fail++;}
console.log(fail?`${fail} failures`:`all ${cases.length} classification + enhancement + orchestrator/QC checks passed`);
process.exit(fail?1:0);
