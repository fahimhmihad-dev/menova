import { register } from "node:module";
register("./ts-resolver.mjs", import.meta.url);
const { extractDeterministicMemories, mayContainMemory, memoryCommand } = await import("../lib/ai-memory.ts");

let fail = 0;
const has = (msg, re) => {
  const got = extractDeterministicMemories(msg);
  if (!got.some((g) => re.test(g.memory))) { console.log("FAIL", JSON.stringify(msg), "expected", re, "got", got); fail++; }
};
const none = (msg) => {
  const got = extractDeterministicMemories(msg);
  if (got.length) { console.log("FAIL(none)", JSON.stringify(msg), got); fail++; }
};

// Fahim's exact failing messages
has("Mihad nam amar", /User's name is Mihad/);
has("Tui kore bolle hobe", /addressed as 'tui'/);
has("amar nam Mihad", /User's name is Mihad/);
has("amar nam Fahim H Mihad, ami Gazipur e thaki, short answer pochondo kori", /User's name is Fahim/);
has("ami Gazipur e thaki", /User lives in Gazipur/);
has("short answer pochondo kori", /short answers/);
has("আমার নাম মিহাদ", /User's name is মিহাদ/);
has("তুই করে বললে হবে", /addressed as 'tui'/);
has("আপনি করে বলুন", /addressed as 'apni'/);
has("tumi kore bolo", /addressed as 'tumi'/);
has("My name is Rahim", /User's name is Rahim/);
has("call me Rahim", /User's name is Rahim/);
has("I live in Dhaka", /User lives in Dhaka/);
has("banglay bolo", /Bangla script/);
has("english e bolo", /replies in English/);
has("mone rekho ami cricket valo bashi", /asked to remember/);
// No false saves
none("Kire amar nam ki");
none("amar nam ki?");
none("what is the temperature now");
none("make a video of a cat");
none("2+2 koto?");
// Gate + commands
for (const m of ["Mihad nam amar", "Tui kore bolle hobe"]) {
  if (!mayContainMemory(m)) { console.log("FAIL gate", m); fail++; }
}
if (memoryCommand("Kire amar nam ki")?.type !== "name") { console.log("FAIL name cmd"); fail++; }
if (memoryCommand("amar somporke ki jano?")?.type !== "list") { console.log("FAIL list cmd"); fail++; }

console.log(fail ? `${fail} FAILURES` : "all ai-memory tests pass");
process.exit(fail ? 1 : 0);
