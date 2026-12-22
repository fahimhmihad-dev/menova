import { register } from "node:module";
register("./ts-resolver.mjs", import.meta.url);
const { classifyImagePrompt, enhanceImagePrompt } = await import("../lib/image-prompt.ts");
const { planImageRequest, qualityControlImage } = await import("../lib/image-orchestrator.ts");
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
 ["poster text Sale",/exact accurate/,null],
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
console.log(fail?`${fail} failures`:`all ${cases.length} classification + enhancement + orchestrator/QC checks passed`);
process.exit(fail?1:0);
