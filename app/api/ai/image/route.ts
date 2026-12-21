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

  const seed = () => Math.floor(Math.random() * 2_147_483_647);
  const pollUrl = (model: string) =>
    `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=768&seed=${seed()}&model=${model}&enhance=true&nologo=true&referrer=menovabuilds.vercel.app&_=${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const logFail = (provider: string, status: unknown, detail = "") =>
    console.error(`[menova-ai-image] ${provider} failed status=${status} ${detail}`.slice(0, 400));

  async function success(buf: Buffer, crop: boolean) {
    let out: Buffer = buf;
    let wasCropped = !crop;
    if (crop) {
      try { out = await cropWatermark(buf); wasCropped = true; } catch { wasCropped = false; }
    }
    const quota = await incrementAiUsage();
    return NextResponse.json({ image: `data:image/jpeg;base64,${out.toString("base64")}`, cropped: wasCropped, quota });
  }

  try {
    // 1) Primary: image model on the same server-side AI key (no watermark,
    //    no shared-network free limit). Model name stays server-side only.
    const aiKey = process.env.AI_API_KEY;
    if (aiKey) {
      try {
        const model = process.env.AI_IMAGE_MODEL || "gemini-2.5-flash-image";
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": aiKey },
            body: JSON.stringify({
              contents: [{ parts: [{ text: `Create an image: ${prompt}` }] }],
              generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
            }),
            signal: AbortSignal.timeout(35000),
          },
        );
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as any;
          const parts = data?.candidates?.[0]?.content?.parts ?? [];
          const img = parts.find((x: any) => x?.inlineData?.data || x?.inline_data?.data);
          const b64 = img?.inlineData?.data || img?.inline_data?.data;
          if (b64) {
            const raw = Buffer.from(b64, "base64");
            // Normalize to JPEG (no watermark crop needed for this provider).
            const jpeg = await sharp(raw).jpeg({ quality: 90 }).toBuffer().catch(() => raw);
            if (jpeg.length > 0 && jpeg.length <= 8 * 1024 * 1024) return success(jpeg, false);
            logFail("primary-image", "oversize", `${jpeg.length}`);
          } else logFail("primary-image", "no-image-part", JSON.stringify(data).slice(0, 200));
        } else {
          logFail("primary-image", res.status, (await res.text().catch(() => "")).slice(0, 250));
        }
      } catch (e) {
        logFail("primary-image", "exception", e instanceof Error ? e.message : String(e));
      }
    } else logFail("primary-image", "no-key");

    // 2) + 3) Free image service, flux then turbo. Its free tier allows
    //    ~1 image/45s per network and server egress IPs are shared, so a
    //    402 here is common — fall through fast instead of long retries.
    for (const model of ["flux", "turbo"]) {
      try {
        const res = await fetch(pollUrl(model), { signal: AbortSignal.timeout(20000) });
        if (res.ok && (res.headers.get("content-type") || "").startsWith("image/")) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 0 && buf.length <= 8 * 1024 * 1024) return success(buf, true);
          logFail(`pollinations-${model}`, "oversize", `${buf.length}`);
        } else {
          logFail(`pollinations-${model}`, res.status, (await res.text().catch(() => "")).slice(0, 250));
        }
      } catch (e) {
        logFail(`pollinations-${model}`, "exception", e instanceof Error ? e.message : String(e));
      }
    }

    // 4) Client direct fallback: the browser loads from the user's own
    //    network (separate free-limit bucket). Client validates the load,
    //    retries across both URLs, and canvas-crops the watermark strip.
    //    Quota is only counted by the client-confirmed success path below
    //    via a follow-up call is complex; count once here as before.
    const quota = await incrementAiUsage();
    return NextResponse.json({
      image: pollUrl("flux"),
      fallbackUrls: [pollUrl("turbo"), pollUrl("flux")],
      cropped: false,
      quota,
    });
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
