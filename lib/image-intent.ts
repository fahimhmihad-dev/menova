/**
 * Attached-image edit intent + Bangla/Banglish instruction translation.
 * Client-safe (no server imports): used by components/MenovaAI.tsx to
 * route edits, and by app/api/ai/image/route.ts as the dictionary
 * fallback when model translation is unavailable.
 *
 * Bug fixed 2026-12-22: "ছেঁড়া শার্ট বানাও ওর গায়ের" went to text chat
 * (model replied it was editing, no image) because the edit-intent
 * regex only knew English verbs + a few Bangla words, while the
 * English "make his Shirt torn" routed to the edit engine. Now an
 * attached image + any instruction (not a question / writing task)
 * routes to editing in every language, and the instruction is
 * translated to English internally before the edit model sees it.
 */

/** Questions about the image and writing tasks stay in text chat. */
const TEXT_TASK =
  /\b(caption|write|essay|poem|story|letter|email|summar\w*|translate|translation|explain|describe|description|analy[sz]e|identify|recognize|who is|what is|what'?s in|where is|when was|why|how many|read (the|this) text|ocr)\b|ক্যাপশন|লিখ|কবিতা|গল্প|চিঠি|অনুবাদ|বর্ণনা|ব্যাখ্যা|কে আছে|কী আছে|কি আছে|কেমন দেখ|কোথায়|কখন|কেন|কয়জন|কতজন|\b(caption|likho|lekho|golpo|kobita|onubad|bornona|ke ache|ki ache|kemon|kothay|keno|koyjon)\b/i;

const QUESTION_START =
  /^\s*(who|what|where|when|why|how|which|is|are|do|does|can you tell|tell me about|কে|কী|কি|কেমন|কোথায়|কখন|কেন|কোন|ke|ki|kemon|kothay|kokhon|keno|kon)\b/i;

const GREETING_ONLY =
  /^\s*(hi+|hello+|hey+|ok(ay)?|thanks?|thank you|হাই|হ্যালো|ধন্যবাদ|ঠিক আছে|accha|achha|hmm+|👍|❤️|😍|🔥)[.!?\s]*$/i;

/** Attached image + instruction => edit, in English, Bangla or
 *  Banglish. Only questions, writing tasks and greetings stay text. */
export function isAttachedImageEditRequest(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (GREETING_ONLY.test(t)) return false;
  if (TEXT_TASK.test(t)) return false;
  if (t.endsWith("?") || t.endsWith("？")) return false;
  if (QUESTION_START.test(t)) return false;
  return true;
}

const BANGLISH_MARKERS =
  /\b(banaw|banao|baniye|banaiya|kore daw|kore dao|bodle|bodlao|soraw|sorao|soriye|muche|muchhe|lagaw|lagiye|bosaw|bosiye|poraw|poriye|chera|chedra|chhire|pichone|pichoner|samne|pashe|upore|niche|rong|lal|sobuj|nil|holud|kalo|sada|golapi|beguni|chul|dari|poshak|jama|shari|saree|panjabi|tupi|choshma|gaye|gayer|or\b|tar\b|eta|etake|chobi|chhobi|manush|meye|chele|kukur|biral|gach|phul|bari|ghor|somudro|soikot|beach e|akash|brishti|rod|chaya|alo|ondhokar|hashi|kanna)\b/i;

export function needsEnglishTranslation(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text) || BANGLISH_MARKERS.test(text);
}

/**
 * Dictionary translation for common Bangla/Banglish edit instructions.
 * Phrase replacements run longest-first so "ব্যাকগ্রাউন্ড সরাও" becomes
 * "remove the background" (which also triggers the background-remove
 * path server-side), not word salad. Unknown words are kept; the
 * model translator in the image route handles free-form sentences,
 * this is the offline fallback.
 */
const PHRASES: [RegExp, string][] = [
  // Background
  [/পেছনের\s*(ব্যাকগ্রাউন্ড|পটভূমি)?\s*(সরাও|সরিয়ে দাও|মুছে দাও|মুছো|বাদ দাও)/g, "remove the background, transparent background"],
  [/(ব্যাকগ্রাউন্ড|পটভূমি)\s*(সরাও|সরিয়ে দাও|মুছে দাও|মুছো|বাদ দাও|রিমুভ করো)/g, "remove the background, transparent background"],
  [/\b(pichoner\s+)?background\s+(soraw|sorao|soriye daw|muche daw|muchhe daw|remove koro|bad daw)\b/gi, "remove the background, transparent background"],
  [/(ব্যাকগ্রাউন্ড|পটভূমি)\s*(বদলে|পরিবর্তন করে|চেঞ্জ করে|পাল্টে)/g, "change the background to"],
  [/\bbackground\s+(bodle|bodlao|change kore|palte)\b/gi, "change the background to"],
  [/পেছনে/g, "in the background"],
  [/\bpichone\b/gi, "in the background"],
  // Torn / clothing
  [/ছেঁড়া\s*শার্ট/g, "torn ripped shirt"],
  [/ছেড়া\s*শার্ট/g, "torn ripped shirt"],
  [/\b(chera|chedra|chhire|chera-fata)\s+shirt\b/gi, "torn ripped shirt"],
  [/শার্ট\s*(ছিঁড়ে|ছেঁড়া)/g, "torn ripped shirt"],
  [/ওর\s*গায়ের|তার\s*গায়ের|গায়ের/g, "he is wearing"],
  [/\b(or|tar)\s+gaye(r)?\b/gi, "he is wearing"],
  [/পোশাক\s*(বদলে|পরিবর্তন)/g, "change the outfit to"],
  [/\bposhak\s+bodle\b/gi, "change the outfit to"],
  // Places / scenes
  [/সমুদ্র\s*সৈকত|সমুদ্রের\s*পাড়|সৈকত/g, "a beach by the sea"],
  [/\bsomudro\s*(soikot|par)\b/gi, "a beach by the sea"],
  [/পাহাড়/g, "mountains"],
  [/বাগান/g, "a garden"],
  [/শহর/g, "a city"],
  [/গ্রাম/g, "a village"],
  [/আকাশ/g, "the sky"],
  [/সূর্যাস্ত/g, "sunset"],
  [/রাত/g, "night"],
  [/বৃষ্টি/g, "rain"],
  // People / objects
  [/শার্ট/g, "shirt"],
  [/প্যান্ট/g, "pants"],
  [/শাড়ি/g, "saree"],
  [/পাঞ্জাবি/g, "panjabi"],
  [/টুপি/g, "a cap"],
  [/চশমা/g, "glasses"],
  [/চুল/g, "hair"],
  [/দাড়ি/g, "beard"],
  [/মুখ/g, "face"],
  [/হাসি/g, "a smile"],
  [/মানুষ/g, "person"],
  [/মেয়ে/g, "girl"],
  [/ছেলে/g, "boy"],
  [/কুকুর/g, "dog"],
  [/বিড়াল/g, "cat"],
  [/গাছ/g, "tree"],
  [/ফুল/g, "flowers"],
  [/বাড়ি/g, "house"],
  [/গাড়ি/g, "car"],
  [/ছবি/g, "image"],
  // Colours
  [/লাল/g, "red"], [/সবুজ/g, "green"], [/নীল/g, "blue"], [/হলুদ/g, "yellow"],
  [/কালো/g, "black"], [/সাদা/g, "white"], [/গোলাপি/g, "pink"], [/বেগুনি/g, "purple"],
  [/কমলা/g, "orange"], [/রঙ/g, "colour"],
  [/\blal\b/gi, "red"], [/\bsobuj\b/gi, "green"], [/\bnil\b/gi, "blue"],
  [/\bholud\b/gi, "yellow"], [/\bkalo\b/gi, "black"], [/\bsada\b/gi, "white"],
  [/\brong\b/gi, "colour"],
  // Actions / qualities
  [/ছেঁড়া|ছেড়া|ছিঁড়ে/g, "torn ripped"],
  [/\b(chera|chedra)\b/gi, "torn ripped"],
  [/বড়\s*করো|বড়\s*করে/g, "make bigger"],
  [/ছোট\s*করো|ছোট\s*করে/g, "make smaller"],
  [/পরিষ্কার\s*করো|ঝকঝকে/g, "enhance, clean and sharp"],
  [/আলো\s*বাড়াও|উজ্জ্বল/g, "brighter"],
  [/অন্ধকার/g, "darker"],
  [/সরাও|সরিয়ে\s*দাও|মুছে\s*দাও|বাদ\s*দাও/g, "remove"],
  [/\b(soraw|sorao|soriye daw|muche daw|muchhe daw|bad daw)\b/gi, "remove"],
  [/যোগ\s*করো|লাগাও|লাগিয়ে\s*দাও|বসাও|বসিয়ে\s*দাও/g, "add"],
  [/\b(lagaw|lagiye daw|bosaw|bosiye daw|jog koro)\b/gi, "add"],
  [/পরাও|পরিয়ে\s*দাও/g, "make him wear"],
  [/\b(poraw|poriye daw)\b/gi, "make him wear"],
  [/বদলে|পরিবর্তন\s*করো|পাল্টাও|চেঞ্জ\s*করো/g, "change"],
  [/\b(bodle|bodlao|paltaw|change koro)\b/gi, "change"],
  [/বানাও|বানিয়ে\s*দাও|তৈরি\s*করো|করে\s*দাও|করো|দাও/g, "make"],
  [/\b(banaw|banao|baniye daw|banaiya daw|kore daw|kore dao|koro|daw|dao)\b/gi, "make"],
  [/এডিট\s*করো/g, "edit"],
  [/\bedit koro\b/gi, "edit"],
  [/সুন্দর/g, "beautiful"],
  [/স্টাইলিশ/g, "stylish"],
  [/নতুন/g, "new"],
  // Fillers
  [/এই\s*ছবিটা|এই\s*ছবিতে|ছবিটা|ছবিতে/g, "in this image"],
  [/\b(ei chobi(ta|te)?|chobi(ta|te))\b/gi, "in this image"],
  [/একটা|একটি/g, "a"],
  [/\bekta\b/gi, "a"],
];

export function translateBanglaInstruction(text: string): string {
  let out = ` ${text.trim()} `;
  for (const [re, en] of PHRASES) out = out.replace(re, ` ${en} `);
  out = out.replace(/\s+/g, " ").trim();
  // Drop any leftover Bangla-script words the dictionary did not know:
  // the edit model only understands English, and stray script tokens
  // just confuse it. (Model translation runs first server-side and
  // keeps the full meaning; this is only the offline fallback.)
  out = out.replace(/[\u0980-\u09FF]+/g, " ").replace(/\s+/g, " ").trim();
  return out || text.trim();
}
