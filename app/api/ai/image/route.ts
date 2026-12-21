import { NextResponse } from "next/server";
import { getAiQuota, incrementAiUsage } from "@/lib/ai-usage";
import { getSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Menova AI image generation.
 *  Auth required (same login gate as chat) and each successful image
 *  counts as one message toward the shared public 500/day quota.
 *  The image is fetched server-side and returned as a data URL so no
 *  provider details ever reach the browser. */

const rateStore = globalThis as unknown as { __menovaAiImgRate?: Map<string, number> };
function rateLimited(userId: string): boolean {
  if (!rateStore.__menovaAiImgRate) rateStore.__menovaAiImgRate = new Map();
  const now = Date.now();
  const last = rateStore.__menovaAiImgRate.get(userId) ?? 0;
  if (now - last < 5000) return true;
  rateStore.__menovaAiImgRate.set(userId, now);
  return false;
}

export async function POST(req: Request) {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const sb = getSupabase();
  let userId = "";
  if (token && sb) {
    try {
      const { data, error } = await sb.auth.getUser(token);
      if (!error && data?.user?.id) userId = data.user.id;
    } catch {
      userId = "";
    }
  }
  if (!userId) {
    return NextResponse.json(
      { error: "login_required", reply: "Please log in to create images with Menova AI. Sign up is free." },
      { status: 401 },
    );
  }
  if (rateLimited(userId)) {
    return NextResponse.json(
      { error: "rate_limited", reply: "Please wait a few seconds before creating another image." },
      { status: 429 },
    );
  }

  const b = (await req.json().catch(() => ({}))) as { prompt?: string };
  const prompt = (b.prompt || "").toString().trim().slice(0, 500);
  if (!prompt) {
    return NextResponse.json(
      { error: "prompt_required", reply: "Please describe the image you want to create." },
      { status: 400 },
    );
  }

  const before = await getAiQuota();
  if (before.remaining <= 0) {
    return NextResponse.json(
      {
        error: "quota_exhausted",
        reply: "Sorry! Today's Menova AI free quota (500 messages) is used up. Please try again tomorrow — the quota resets every day.",
        quota: before,
      },
      { status: 429 },
    );
  }

  try {
    const seed = Math.floor(Math.random() * 1_000_000);
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=768&seed=${seed}&nologo=true&referrer=menovabuilds.vercel.app`;
    // Upstream free tier allows ~1 image/45s per network; Vercel egress IPs
    // are shared, so a 402/429 here does not mean the user's own network is
    // limited. Retry once, then hand the URL to the browser to load directly.
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(url, { signal: AbortSignal.timeout(45000) }).catch(() => null);
      if (res?.ok && (res.headers.get("content-type") || "").startsWith("image/")) {
        const type = res.headers.get("content-type") || "image/jpeg";
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 0 && buf.length <= 8 * 1024 * 1024) {
          const quota = await incrementAiUsage();
          return NextResponse.json({
            image: `data:${type.split(";")[0]};base64,${buf.toString("base64")}`,
            quota,
          });
        }
      }
      if (res && res.status !== 402 && res.status !== 429) break;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 9000));
      else {
        const quota = await incrementAiUsage();
        return NextResponse.json({ image: url, quota });
      }
    }
    throw new Error("upstream unavailable");
  } catch {
    return NextResponse.json(
      {
        error: "image_unavailable",
        reply: "Sorry, I could not create that image right now. Please try again in a little while, or try a simpler description.",
        quota: await getAiQuota(),
      },
      { status: 502 },
    );
  }
}
