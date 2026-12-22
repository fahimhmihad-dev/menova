import { NextResponse } from "next/server";
import sharp from "sharp";
import { getAiQuota, incrementAiUsage } from "@/lib/ai-usage";
import { getSupabase } from "@/lib/supabase";
import { logAiEvent } from "@/lib/ai-events";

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
    .jpeg({ quality: 94 })
    .toBuffer();
}

/** The free upstream sometimes returns HTTP 200 with a branded
 *  "Busy right now" placeholder card instead of the generated image.
 *  Signature: solid cream (#fef8e8) bands across the top and the
 *  lower quarter (where its text/branding sits). A real generation
 *  essentially never has both. Treat as failure, never show it. */
async function isBusyPlaceholder(buf: Buffer): Promise<boolean> {
  try {
    const { data, info } = await sharp(buf).resize(96, 96, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const cream = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels;
      return data[i] > 242 && data[i + 1] > 232 && data[i + 1] < 253 && data[i + 2] > 205 && data[i + 2] < 245 && data[i] - data[i + 2] > 10;
    };
    const rowFrac = (y: number) => {
      let hit = 0;
      for (let x = 0; x < info.width; x++) if (cream(x, y)) hit++;
      return hit / info.width;
    };
    const hasBand = (y0: number, y1: number) => {
      let run = 0;
      for (let y = y0; y < y1; y++) { run = rowFrac(y) > 0.75 ? run + 1 : 0; if (run >= 4) return true; }
      return false;
    };
    return hasBand(0, 16) && hasBand(64, 96);
  } catch { return false; }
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
  const startedAt = Date.now();
  const sb = getSupabase();
  let userId = "";
  let userEmail = "";
  if (token && sb) {
    try {
      const { data, error } = await sb.auth.getUser(token);
      if (!error && data?.user?.id) { userId = data.user.id; userEmail = data.user.email || ""; }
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


  const seed = () => Math.floor(Math.random() * 2_147_483_647);
  // Quality prompt enhancement: keep user's subject/style, add detail cues.
  // Don't force photorealism when they asked for illustration/cartoon/logo etc.
  const stylized = /cartoon|anime|illustrat|logo|icon|pixel|watercolou?r|sketch|drawing|painting|3d render|vector|emoji|sticker/i.test(prompt);
  const enhanced = stylized
    ? `${prompt}, highly detailed, clean composition, sharp focus, rich colours, professional quality, no watermark, no blurry areas, no distorted shapes`
    : `${prompt}, photorealistic, ultra detailed, sharp focus, natural lighting, realistic skin and textures, high dynamic range, professional photography, 8k quality, no watermark, no blur, no distorted anatomy, no extra fingers`;
  const pollUrl = (model: string) =>
    `https://image.pollinations.ai/prompt/${encodeURIComponent(enhanced)}?width=1024&height=1024&seed=${seed()}${model ? `&model=${model}` : ""}&nologo=true&enhance=true&referrer=menovabuilds.vercel.app&_=${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const logFail = (provider: string, status: unknown, detail = "") =>
    console.error(`[menova-ai-image] ${provider} failed status=${status} ${detail}`.slice(0, 400));

  async function success(buf: Buffer, crop: boolean) {
    let out: Buffer = buf;
    let wasCropped = !crop;
    if (crop) {
      try { out = await cropWatermark(buf); wasCropped = true; } catch { wasCropped = false; }
    }
    const quota = await incrementAiUsage();
    await logAiEvent({ userId, userEmail, kind: "image", prompt, provider: "primary", success: true, latencyMs: Date.now() - startedAt });
    return NextResponse.json({ image: `data:image/jpeg;base64,${out.toString("base64")}`, cropped: wasCropped, quota });
  }

  try {
    // 0) NVIDIA NIM FLUX.1-dev first (highest quality), then schnell.
    //    Server-side only; provider name never reaches UI.
    if (process.env.NVIDIA_API_KEY) {
      for (const cfg of [
        { model: "flux.1-dev", steps: 35, cfg_scale: 3.5, timeout: 50000 },
        { model: "flux.1-schnell", steps: 4, cfg_scale: 0, timeout: 45000 },
      ]) {
        try {
          const res = await fetch(`https://ai.api.nvidia.com/v1/genai/black-forest-labs/${cfg.model}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${process.env.NVIDIA_API_KEY}` },
            body: JSON.stringify({ prompt: enhanced, width: 1024, height: 1024, steps: cfg.steps, cfg_scale: cfg.cfg_scale, seed: seed(), samples: 1 }),
            signal: AbortSignal.timeout(cfg.timeout),
          });
          if (res.ok) {
            const data = (await res.json().catch(() => null)) as any;
            const art = data?.artifacts?.[0];
            const b64 = art?.base64;
            if (b64 && (!art.finishReason || art.finishReason === "SUCCESS")) {
              const raw = Buffer.from(b64, "base64");
              if (raw.length > 0 && raw.length <= 8 * 1024 * 1024 && !(await isBusyPlaceholder(raw))) {
                const jpeg = await sharp(raw).jpeg({ quality: 94 }).toBuffer().catch(() => raw);
                return success(jpeg, false);
              }
              logFail(`nim-${cfg.model}`, "bad-image", `${raw.length}`);
            } else logFail(`nim-${cfg.model}`, "no-image", JSON.stringify(data).slice(0, 200));
          } else logFail(`nim-${cfg.model}`, res.status, (await res.text().catch(() => "")).slice(0, 250));
        } catch (e) { logFail(`nim-${cfg.model}`, "exception", e instanceof Error ? e.message : String(e)); }
      }
    }

    // 0b) Cloudflare Workers AI (flux-1-schnell, max steps) when configured.
    const cfAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
    const cfToken = process.env.CLOUDFLARE_API_TOKEN;
    if (cfAccount && cfToken) {
      try {
        const res = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${cfAccount}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfToken}` },
            body: JSON.stringify({ prompt: enhanced, steps: 8 }),
            signal: AbortSignal.timeout(45000),
          },
        );
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as any;
          const b64 = data?.result?.image;
          if (b64) {
            const raw = Buffer.from(b64, "base64");
            if (raw.length > 0 && raw.length <= 8 * 1024 * 1024 && !(await isBusyPlaceholder(raw))) {
              const jpeg = await sharp(raw).jpeg({ quality: 94 }).toBuffer().catch(() => raw);
              return success(jpeg, false);
            }
            logFail("cloudflare-image", "bad-image", `${raw.length}`);
          } else logFail("cloudflare-image", "no-image", JSON.stringify(data).slice(0, 200));
        } else logFail("cloudflare-image", res.status, (await res.text().catch(() => "")).slice(0, 250));
      } catch (e) { logFail("cloudflare-image", "exception", e instanceof Error ? e.message : String(e)); }
    }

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
              contents: [{ parts: [{ text: `Create an image: ${enhanced}` }] }],
              generationConfig: { responseModalities: ["IMAGE"] },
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
            const jpeg = await sharp(raw).jpeg({ quality: 94 }).toBuffer().catch(() => raw);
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
    for (const model of ["flux", "", "turbo"]) {
      try {
        const res = await fetch(pollUrl(model), { signal: AbortSignal.timeout(20000) });
        if (res.ok && (res.headers.get("content-type") || "").startsWith("image/")) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 0 && buf.length <= 8 * 1024 * 1024) {
            if (await isBusyPlaceholder(buf)) { logFail(`pollinations-${model}`, "busy-placeholder", `${buf.length}`); continue; }
            return success(buf, true);
          }
          logFail(`pollinations-${model}`, "oversize", `${buf.length}`);
        } else {
          logFail(`pollinations-${model}`, res.status, (await res.text().catch(() => "")).slice(0, 250));
        }
      } catch (e) {
        logFail(`pollinations-${model}`, "exception", e instanceof Error ? e.message : String(e));
      }
    }

    // 3b) Optional Hugging Face router fallback (needs HF_API_KEY;
    //     anonymous access returns 401, verified). No watermark.
    if (process.env.HF_API_KEY) {
      try {
        const res = await fetch("https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-dev", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.HF_API_KEY}` },
          body: JSON.stringify({ inputs: enhanced, parameters: { num_inference_steps: 28, guidance_scale: 3.5, width: 1024, height: 1024 } }),
          signal: AbortSignal.timeout(45000),
        });
        if (res.ok && (res.headers.get("content-type") || "").startsWith("image/")) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 0 && !(await isBusyPlaceholder(buf))) {
            const jpeg = await sharp(buf).jpeg({ quality: 94 }).toBuffer().catch(() => buf);
            return success(jpeg, false);
          }
          logFail("hf-router", "bad-image", `${buf.length}`);
        } else logFail("hf-router", res.status, (await res.text().catch(() => "")).slice(0, 200));
      } catch (e) { logFail("hf-router", "exception", e instanceof Error ? e.message : String(e)); }
    }

    // 4) Client direct fallback: the browser loads from the user's own
    //    network (separate free-limit bucket). Client validates the load,
    //    retries across both URLs, and canvas-crops the watermark strip.
    //    Quota is only counted by the client-confirmed success path below
    //    via a follow-up call is complex; count once here as before.
    const quota = await incrementAiUsage();
    await logAiEvent({ userId, userEmail, kind: "image", prompt, provider: "fallback", success: true, error: "server providers busy; browser fallback used", latencyMs: Date.now() - startedAt });
    return NextResponse.json({
      image: pollUrl("flux"),
      fallbackUrls: [pollUrl("flux"), pollUrl(""), pollUrl("turbo")],
      cropped: false,
      quota,
    });
  } catch {
    await logAiEvent({ userId, userEmail, kind: "error", prompt, provider: "none", success: false, error: "image generation failed", latencyMs: Date.now() - startedAt });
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
