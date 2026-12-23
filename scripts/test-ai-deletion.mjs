import { register } from "node:module";
register("./ts-resolver.mjs", import.meta.url);
const { detectDeleteRequest } = await import("../lib/ai-deletion.ts");

let fail = 0;
const is = (msg, scope) => {
  const got = detectDeleteRequest(msg);
  if ((got?.scope || null) !== scope) { console.log("FAIL", JSON.stringify(msg), "expected", scope, "got", got); fail++; }
};

// Full deletion — English
is("delete my data", "all");
is("Delete all my data please", "all");
is("erase my personal data", "all");
is("remove all my information", "all");
is("delete everything you know about me", "all");
is("clear my chat history", "all");
// Full deletion — Banglish
is("amar data delete koro", "all");
is("amar sob data muche dao", "all");
is("amar tothyo muche felo", "all");
is("delete kore dao amar data", "all");
// Full deletion — Bangla script
is("আমার ডেটা মুছে দাও", "all");
is("আমার সব তথ্য মুছে ফেলো", "all");
is("ডেটা ডিলিট করো", "all");
// Memory only
is("delete my memory", "memory");
is("amar memory delete koro", "memory");
is("memory muche dao", "memory");
is("আমার মেমোরি মুছে দাও", "memory");
// Not deletion requests
is("how do I delete my data?", null);
is("kivabe data delete korbo", null);
is("amar nam ki", null);
is("make a video of a cat", null);
is("delete this image background", null);
is("what is the temperature now", null);

console.log(fail ? `${fail} FAILURES` : "all deletion detection tests pass");
process.exit(fail ? 1 : 0);
