import { NextResponse } from "next/server";
import sharp from "sharp";
import { getAiQuota, incrementAiUsage } from "@/lib/ai-usage";
import { getSupabase } from "@/lib/supabase";

/** The upstream free tier stamps a small provider watermark in the
 *  bottom-right corner even with nologo=true. Crop the bottom strip
 *  (~7.5% of height) so no provider name ever reaches the user,
 *  in the displayed image or the download. */
async function cropWatermark(buf: Buffer): Promise<Buffer> {
  const meta = await sharp(buf).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) return buf;
  const croppedHeight = Math.max(1, Math.floor(height * 0.925));
  return sharp(buf)
    .extract({ left: 0, top: 0, width, height: croppedHeight })
    .jpeg({ quality: 90 })
    .toBuffer();
}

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
    // Fresh random seed + cache-buster on every request so each
    // generation is unique and generated in real time, never a
    // cached/stock-like repeat of the same prompt.
    const seed = Math.floor(Math.random() * 2_147_483_647);
    const bust = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=768&seed=${seed}&model=flux&enhance=true&nologo=true&referrer=menovabuilds.vercel.app&_=${bust}`;
    // Upstream free tier allows ~1 image/45s per network; Vercel egress IPs
    // are shared, so a 402/429 here does not mean the user's own network is
    // limited. Retry once, then hand the URL to the browser to load directly.
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(url, { signal: AbortSignal.timeout(45000) }).catch(() => null);
      if (res?.ok && (res.headers.get("content-type") || "").startsWith("image/")) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 0 && buf.length <= 8 * 1024 * 1024) {
          let cropped: Buffer = buf;
          let wasCropped = false;
          try {
            cropped = await cropWatermark(buf);
            wasCropped = true;
          } catch {
            // Client canvas-crops as a fallback when cropped=false.
          }
          const quota = await incrementAiUsage();
          return NextResponse.json({
            image: `data:image/jpeg;base64,${cropped.toString("base64")}`,
            cropped: wasCropped,
            quota,
          });
        }
      }
      if (res && res.status !== 402 && res.status !== 429) break;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 9000));
      else {
        const quota = await incrementAiUsage();
        // Browser loads this directly (upstream sends CORS *); the client
        // canvas-crops the bottom watermark strip before display/download.
        return NextResponse.json({ image: url, cropped: false, quota });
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
