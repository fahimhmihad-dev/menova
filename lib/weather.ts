/** Live weather for Menova AI (server-side only).
 *  Open-Meteo free API, no key. Weather/temperature questions are
 *  answered deterministically with real data — never "I don't have
 *  live access". No city named -> Dhaka, Bangladesh (user base).
 *  A named city is resolved via Open-Meteo geocoding. */

interface Place { name: string; country: string; lat: number; lon: number; timezone: string }

const DEFAULT_PLACE: Place = {
  name: "Dhaka", country: "Bangladesh", lat: 23.8103, lon: 90.4125, timezone: "Asia/Dhaka",
};

// Common Bangladesh cities (English / Banglish / Bangla spellings)
// resolved locally so spelling variants never miss.
const BD_CITIES: Record<string, Place> = {};
function bd(name: string, lat: number, lon: number, aliases: string[]) {
  const p: Place = { name, country: "Bangladesh", lat, lon, timezone: "Asia/Dhaka" };
  for (const a of aliases) BD_CITIES[a.toLowerCase()] = p;
}
bd("Dhaka", 23.8103, 90.4125, ["dhaka", "ঢাকা", "ঢাকায়", "ঢাকার"]);
bd("Chattogram", 22.3569, 91.7832, ["chattogram", "chittagong", "চট্টগ্রাম", "চট্টগ্রামে"]);
bd("Khulna", 22.8456, 89.5403, ["khulna", "খুলনা", "খুলনায়"]);
bd("Rajshahi", 24.3745, 88.6042, ["rajshahi", "রাজশাহী", "রাজশাহীতে"]);
bd("Sylhet", 24.9045, 91.8611, ["sylhet", "সিলেট", "সিলেটে"]);
bd("Barishal", 22.701, 90.3535, ["barishal", "barisal", "বরিশাল", "বরিশালে"]);
bd("Rangpur", 25.7439, 89.2752, ["rangpur", "রংপুর", "রংপুরে"]);
bd("Mymensingh", 24.7471, 90.4203, ["mymensingh", "ময়মনসিংহ", "ময়মনসিংহে"]);
bd("Gazipur", 23.9999, 90.4203, ["gazipur", "গাজীপুর", "গাজীপুরে"]);
bd("Narayanganj", 23.6238, 90.5, ["narayanganj", "নারায়ণগঞ্জ"]);
bd("Cumilla", 23.4607, 91.1809, ["cumilla", "comilla", "কুমিল্লা", "কুমিল্লায়"]);
bd("Cox's Bazar", 21.4272, 92.0058, ["cox's bazar", "coxs bazar", "cox bazar", "কক্সবাজার", "কক্সবাজারে"]);
bd("Jashore", 23.1697, 89.2137, ["jashore", "jessore", "যশোর"]);
bd("Bogura", 24.8465, 89.3776, ["bogura", "bogra", "বগুড়া"]);
bd("Dinajpur", 25.6279, 88.6332, ["dinajpur", "দিনাজপুর"]);

const WEATHER_RE =
  /\b(weather|temperature|temp|forecast|rain|raining|sunny|cloudy|humidity|how hot|how cold|degrees?)\b|\b(abohawa|abhawaa|tapmatra|brishti|bristi|rod|meghla|gorom|thanda)\b|(আবহাওয়া|তাপমাত্রা|বৃষ্টি|রোদ|মেঘলা|গরম|ঠান্ডা|আর্দ্রতা)/i;

export function isWeatherQuestion(message: string): boolean {
  const m = message.trim();
  if (m.length < 3 || m.length > 300) return false;
  // Coding/math about temperature conversion etc. is not weather.
  if (/\b(code|function|program|convert|conversion|celsius to fahrenheit|fahrenheit to celsius)\b|কোড/i.test(m)) return false;
  return WEATHER_RE.test(m);
}

type Lang = "en" | "bn" | "banglish";
function detectLang(message: string): Lang {
  if (/[\u0980-\u09FF]/.test(message)) return "bn";
  if (/\b(abohawa|tapmatra|brishti|bristi|koto|ekhon|ajke|ajker|kemon|gorom|thanda|rod|meghla)\b/i.test(message)) return "banglish";
  return "en";
}

/** City named in the message, or null. Known BD cities first, then
 *  "in/at/of <City>" capture for geocoding. */
function extractCity(message: string): { place: Place } | { query: string } | null {
  const lower = ` ${message.toLowerCase()} `;
  for (const [alias, place] of Object.entries(BD_CITIES)) {
    if (lower.includes(alias)) return { place };
  }
  const m = message.match(/\b(?:in|at|of|for)\s+([A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+){0,2})/);
  if (m) {
    const q = m[1].replace(/\s+(today|now|please)$/i, "").trim();
    if (q && !/^(the|a|an)$/i.test(q)) return { query: q };
  }
  // Banglish: "<city> te/e/er abohawa" — first word before weather word.
  const b = message.match(/^([A-Za-z]{3,})\s+(?:te|e|er|tey)\b/i);
  if (b && !WEATHER_RE.test(b[1])) return { query: b[1] };
  return null;
}

async function geocode(query: string): Promise<Place | null> {
  try {
    const res = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: { name: string; country?: string; latitude: number; longitude: number; timezone?: string }[];
    };
    const r = data.results?.[0];
    if (!r) return null;
    return {
      name: r.name, country: r.country || "", lat: r.latitude, lon: r.longitude,
      timezone: r.timezone || "auto",
    };
  } catch {
    return null;
  }
}

// WMO weather codes -> condition label + emoji.
function condition(code: number, isDay: boolean, lang: Lang): { label: string; emoji: string } {
  const table: Record<number, [string, string, string, string]> = {
    // code: [en, bn, banglish, emoji(day)]
    0: ["Clear sky", "পরিষ্কার আকাশ", "porishkar akash", "☀️"],
    1: ["Mainly clear", "প্রায় পরিষ্কার", "pray porishkar", "🌤️"],
    2: ["Partly cloudy", "আংশিক মেঘলা", "angshik meghla", "⛅"],
    3: ["Overcast", "মেঘাচ্ছন্ন", "meghachchhonno", "☁️"],
    45: ["Foggy", "কুয়াশাচ্ছন্ন", "kuashachchhonno", "🌫️"],
    48: ["Foggy", "কুয়াশাচ্ছন্ন", "kuashachchhonno", "🌫️"],
    51: ["Light drizzle", "হালকা গুঁড়ি গুঁড়ি বৃষ্টি", "halka guri guri brishti", "🌦️"],
    53: ["Drizzle", "গুঁড়ি গুঁড়ি বৃষ্টি", "guri guri brishti", "🌦️"],
    55: ["Drizzle", "গুঁড়ি গুঁড়ি বৃষ্টি", "guri guri brishti", "🌦️"],
    56: ["Freezing drizzle", "হিম গুঁড়ি বৃষ্টি", "him guri brishti", "🌦️"],
    57: ["Freezing drizzle", "হিম গুঁড়ি বৃষ্টি", "him guri brishti", "🌦️"],
    61: ["Light rain", "হালকা বৃষ্টি", "halka brishti", "🌧️"],
    63: ["Rain", "বৃষ্টি", "brishti", "🌧️"],
    65: ["Heavy rain", "ভারী বৃষ্টি", "bhari brishti", "🌧️"],
    66: ["Freezing rain", "হিম বৃষ্টি", "him brishti", "🌧️"],
    67: ["Freezing rain", "হিম বৃষ্টি", "him brishti", "🌧️"],
    71: ["Light snow", "হালকা তুষারপাত", "halka tusharpat", "🌨️"],
    73: ["Snow", "তুষারপাত", "tusharpat", "🌨️"],
    75: ["Heavy snow", "ভারী তুষারপাত", "bhari tusharpat", "❄️"],
    77: ["Snow grains", "তুষারকণা", "tusharkona", "🌨️"],
    80: ["Light showers", "হালকা ঝিরঝিরে বৃষ্টি", "halka jhirjhire brishti", "🌦️"],
    81: ["Showers", "ঝিরঝিরে বৃষ্টি", "jhirjhire brishti", "🌧️"],
    82: ["Violent showers", "প্রচণ্ড বৃষ্টি", "prochondo brishti", "⛈️"],
    85: ["Snow showers", "তুষার ঝিরঝিরে", "tushar jhirjhire", "🌨️"],
    86: ["Snow showers", "তুষার ঝিরঝিরে", "tushar jhirjhire", "🌨️"],
    95: ["Thunderstorm", "বজ্রঝড়", "bojhrojhor", "⛈️"],
    96: ["Thunderstorm with hail", "শিলাবৃষ্টিসহ বজ্রঝড়", "shilavrishtisoho bojhrojhor", "⛈️"],
    99: ["Thunderstorm with hail", "শিলাবৃষ্টিসহ বজ্রঝড়", "shilavrishtisoho bojhrojhor", "⛈️"],
  };
  const row = table[code] ?? ["—", "—", "—", "🌡️"];
  const label = lang === "bn" ? row[1] : lang === "banglish" ? row[2] : row[0];
  const emoji = !isDay && (code === 0 || code === 1) ? "🌙" : row[3];
  return { label, emoji };
}

const L = {
  en: {
    nowIn: (p: string) => `Currently in **${p}**:`,
    feels: "Feels like", high: "Today's high", low: "Tonight's low",
    rain: "Rain probability", humidity: "Humidity", wind: "Wind",
    updated: "Live weather", tomorrow: "Tomorrow", live: "Live weather",
    conditionLabel: "Condition", updatedAt: "Updated",
  },
  bn: {
    nowIn: (p: string) => `বর্তমানে **${p}**-এ:`,
    feels: "অনুভূত হচ্ছে", high: "আজকের সর্বোচ্চ", low: "রাতের সর্বনিম্ন",
    rain: "বৃষ্টির সম্ভাবনা", humidity: "আর্দ্রতা", wind: "বাতাস",
    updated: "লাইভ আবহাওয়া", tomorrow: "আগামীকাল", live: "লাইভ আবহাওয়া",
    conditionLabel: "অবস্থা", updatedAt: "হালনাগাদ",
  },
  banglish: {
    nowIn: (p: string) => `Ekhon **${p}** e:`,
    feels: "Feels like", high: "Ajker high", low: "Rater low",
    rain: "Brishtir sombhabona", humidity: "Humidity", wind: "Batas",
    updated: "Live weather", tomorrow: "Agamikal", live: "Live weather",
    conditionLabel: "Condition", updatedAt: "Updated",
  },
} as const;

function fmtTime(iso: string, timezone: string, utcOffsetSeconds = 0): string {
  try {
    // Open-Meteo current.time is local wall-clock without offset;
    // convert to a real instant using utc_offset_seconds.
    const d = new Date(Date.parse(`${iso}Z`) - utcOffsetSeconds * 1000);
    if (Number.isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone === "auto" ? "Asia/Dhaka" : timezone,
      day: "numeric", month: "long", hour: "numeric", minute: "2-digit", hour12: true,
    }).format(d);
  } catch {
    return "";
  }
}

/** Formatted live-weather reply, or null if the fetch failed
 *  (caller then falls through to the normal model chain). */
export async function weatherReply(message: string): Promise<string | null> {
  const lang = detectLang(message);
  const found = extractCity(message);
  let place: Place = DEFAULT_PLACE;
  if (found && "place" in found) place = found.place;
  else if (found && "query" in found) place = (await geocode(found.query)) ?? DEFAULT_PLACE;

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code` +
      `&timezone=${encodeURIComponent(place.timezone)}&forecast_days=2`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      timezone?: string;
      utc_offset_seconds?: number;
      current?: {
        time: string; temperature_2m: number; relative_humidity_2m: number;
        apparent_temperature: number; is_day: number; weather_code: number; wind_speed_10m: number;
      };
      daily?: {
        temperature_2m_max: number[]; temperature_2m_min: number[];
        precipitation_probability_max: (number | null)[]; weather_code: number[];
      };
    };
    const c = data.current;
    if (!c || typeof c.temperature_2m !== "number") return null;
    const d = data.daily;
    const cond = condition(c.weather_code, c.is_day === 1, lang);
    const t = L[lang];
    const placeLabel = place.country ? `${place.name}, ${place.country}` : place.name;
    const round = (n: number) => `${Math.round(n)}°C`;
    const high = d?.temperature_2m_max?.[0] ?? null;
    const low = d?.temperature_2m_min?.[0] ?? null;
    const rain = d?.precipitation_probability_max?.[0] ?? null;
    const tomorrow = d?.temperature_2m_max?.[1] != null && d?.temperature_2m_min?.[1] != null
      ? `${round(d.temperature_2m_min[1])} – ${round(d.temperature_2m_max[1])}, ${condition(d.weather_code?.[1] ?? 3, true, lang).label}`
      : null;
    const when = fmtTime(c.time, data.timezone || place.timezone, data.utc_offset_seconds ?? 0);
    const tempNow = Math.round(c.temperature_2m);
    const coolerTonight = low != null && tempNow - Math.round(low) >= 6;
    const summary = lang === "bn"
      ? rain != null && rain >= 40
        ? "বৃষ্টির সম্ভাবনা আছে, বাইরে বের হলে ছাতা সঙ্গে রাখুন।"
        : tempNow >= 32
          ? "বাইরে বেশ গরম, পর্যাপ্ত পানি পান করুন।"
          : coolerTonight
            ? "এখন আবহাওয়া আরামদায়ক, তবে রাতে আরও ঠান্ডা পড়বে।"
            : tempNow <= 18
              ? "আবহাওয়া ঠান্ডা, বাইরে গেলে গরম কাপড় পরুন।"
              : "আবহাওয়া আরামদায়ক আছে।"
      : lang === "banglish"
        ? rain != null && rain >= 40
          ? "Brishtir sombhabona ache, baire ber hole chhata sathe rakho."
          : tempNow >= 32
            ? "Baire besh gorom, porjapto pani khao."
            : coolerTonight
              ? "Ekhon abohawa aramdayok, tobe rate aro thanda porbe."
              : tempNow <= 18
                ? "Abohawa thanda, baire gele gorom kapor poro."
                : "Abohawa aramdayok ache."
        : rain != null && rain >= 40
          ? "Rain is likely — take an umbrella if you head out."
          : tempNow >= 32
            ? "It's quite hot out — stay hydrated."
            : coolerTonight
              ? "It's pleasantly warm now, but expect cooler weather tonight!"
              : tempNow <= 18
                ? "It's chilly out — dress warmly."
                : "The weather is comfortable right now.";
    // Structured payload for the client weather card. The marker line
    // is parsed by MenovaAI.tsx; the markdown below it is the plain
    // fallback (old clients / copy-paste / parse failure).
    const payload = {
      v: 1,
      place: placeLabel,
      intro: t.nowIn(placeLabel).replace(/\*\*/g, ""),
      liveLabel: t.live,
      emoji: cond.emoji,
      temp: round(c.temperature_2m),
      condition: cond.label,
      feelsLabel: t.feels,
      feels: round(c.apparent_temperature),
      highLabel: t.high,
      high: high != null ? round(high) : null,
      lowLabel: t.low,
      low: low != null ? round(low) : null,
      rainLabel: t.rain,
      rain: rain != null ? `${Math.round(rain)}%` : null,
      conditionLabel: t.conditionLabel,
      humidityLabel: t.humidity,
      humidity: `${Math.round(c.relative_humidity_2m)}%`,
      windLabel: t.wind,
      wind: `${Math.round(c.wind_speed_10m)} km/h`,
      tomorrowLabel: t.tomorrow,
      tomorrow,
      updated: when ? `${t.updatedAt}: ${when}` : t.updated,
      summary,
    };
    const lines = [
      `<!--menova-weather:${JSON.stringify(payload)}-->`,
      t.nowIn(placeLabel),
      "",
      `### ${cond.emoji} ${round(c.temperature_2m)} — ${cond.label}`,
      "",
      `- 🌡️ ${t.feels}: ${round(c.apparent_temperature)}`,
    ];
    if (high != null) lines.push(`- 🔺 ${t.high}: ${round(high)}`);
    if (low != null) lines.push(`- 🔻 ${t.low}: ${round(low)}`);
    if (rain != null) lines.push(`- 🌧️ ${t.rain}: ${Math.round(rain)}%`);
    lines.push(`- 💧 ${t.humidity}: ${Math.round(c.relative_humidity_2m)}%`);
    lines.push(`- 💨 ${t.wind}: ${Math.round(c.wind_speed_10m)} km/h`);
    if (tomorrow) lines.push(`- 📅 ${t.tomorrow}: ${tomorrow}`);
    lines.push("", `_${payload.updated}_`, "", summary);
    return lines.join("\n");
  } catch {
    return null;
  }
}
