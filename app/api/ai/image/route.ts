import { NextResponse } from "next/server";
import sharp from "sharp";
import { getAiQuota, incrementAiUsage } from "@/lib/ai-usage";
import { getSupabase } from "@/lib/supabase";
import { logAiEvent } from "@/lib/ai-events";
import { enhanceImagePrompt } from "@/lib/image-prompt";
import { planImageRequest, detectImageLanguage, qualityControlImage, isBusyPlaceholder, qcLogLine } from "@/lib/image-orchestrator";
import { needsEnglishTranslation, translateBanglaInstruction } from "@/lib/image-intent";
import { parseRequestedAspect } from "@/lib/image-aspect";
import {
  adaptPromptForProvider, classifyEditIntent, classifyFailure,
  engineLogLine, maskCompositeApplies,
  type EditIntent, type ImageProviderId, type ProviderAttempt,
} from "@/lib/image-engine";
import { compositeOutsideMask, maskPngAt, maskStats } from "@/lib/image-mask";

/**
 * Bangla/Banglish image instructions are translated to English
 * internally before the image/edit model sees them (the edit model
 * does not understand Bangla, so "ছেঁড়া শার্ট বানাও" produced
 * nothing useful while "make his shirt torn" worked). Model
 * translation first, dictionary fallback; provider names never
 * reach the UI and the user's original text stays in the chat.
 */
async function translateInstruction(prompt: string): Promise<string> {
  if (!needsEnglishTranslation(prompt)) return prompt;
  const providers: { base: string; key: string; model: string }[] = [];
  if (process.env.AI_API_KEY) providers.push({
    base: (process.env.AI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/$/, ""),
    key: process.env.AI_API_KEY,
    model: process.env.AI_MODEL || "gemini-2.5-flash",
  });
  if (process.env.NVIDIA_API_KEY) providers.push({
    base: "https://integrate.api.nvidia.com/v1",
    key: process.env.NVIDIA_API_KEY,
    model: process.env.NVIDIA_MODEL || "z-ai/glm-5.3-flash",
  });
  for (const p of providers) {
    try {
      const res = await fetch(`${p.base}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.key}` },
        body: JSON.stringify({
          model: p.model,
          temperature: 0,
          max_tokens: 200,
          messages: [
            { role: "system", content: "Translate the user's Bengali or Banglish image generation/editing instruction into one clear English imperative sentence for an image model. Banglish is Bengali written in Latin letters (e.g. pagla = crazy, kutta/kukur = dog, biral = cat, meye = girl, chele = boy, chobi = image, banaw = make). Preserve names, colours, objects and any quoted text exactly as written. Output only the English instruction, nothing else." },
            { role: "user", content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const d: any = await res.json().catch(() => null);
      const out = String(d?.choices?.[0]?.message?.content || "").trim().replace(/^["']|["']$/g, "");
      // Accept only a plausible English instruction (quoted Bangla
      // poster text may legitimately remain inside quotes).
      if (out.length >= 3 && out.length <= 400 && /[a-zA-Z]{3,}/.test(out)) return out;
    } catch { /* fall through to next provider / dictionary */ }
  }
  return translateBanglaInstruction(prompt);
}

/**
 * Image architecture: AI Orchestrator (planImageRequest: intent/style/
 * language) -> Generation Engine (text-to-image provider chain) or
 * Editing Engine (attached-image chain, never an unrelated generation)
 * -> Quality Control (qualityControlImage; bad image = retry next
 * provider). Plan + QC logged to ai_events; providers hidden from UI.
 */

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

  const b = (await req.json().catch(() => ({}))) as { prompt?: string; image?: string; mask?: string; maskKind?: string };
  const prompt = (b.prompt || "").toString().trim().slice(0, 500);
  const inputImage = typeof b.image === "string" && /^data:image\/(png|jpe?g|webp);base64,/.test(b.image) && b.image.length < 6_000_000 ? b.image : "";
  // True binary mask (white = edit, black = preserve), sent alongside
  // the ORIGINAL image by the editor — never painted onto it.
  const maskImage = inputImage && typeof b.mask === "string" && /^data:image\/png;base64,/.test(b.mask) && b.mask.length < 3_000_000 ? b.mask : "";
  const maskKind = b.maskKind === "erase" || b.maskKind === "markup" || b.maskKind === "mixed" ? b.maskKind : null;
  if (!prompt) {
    return NextResponse.json(
      { error: "prompt_required", reply: "Please describe the image you want to create." },
      { status: 400 },
    );
  }


  const seed = () => Math.floor(Math.random() * 2_147_483_647);
  // English instruction for the models; original kept for logging/UI.
  const englishPrompt = await translateInstruction(prompt);
  const plan = { ...planImageRequest(englishPrompt, Boolean(inputImage)), language: detectImageLanguage(prompt) };
  // Requested aspect (16:9, 9:16, 1:1, 4:5, "youtube thumbnail"=16:9,
  // "story"=9:16, explicit pixels). Parsed from the original first so
  // Bangla format words survive translation. Null = no aspect asked:
  // generation keeps 1024x1024, edits keep the input's shape. Before
  // this, every provider call hardcoded 1024x1024, so a 16:9 YouTube
  // thumbnail request came back square (2026-12-22).
  const aspect = parseRequestedAspect(prompt) ?? parseRequestedAspect(englishPrompt);
  const genW = aspect?.providerWidth ?? 1024;
  const genH = aspect?.providerHeight ?? 1024;
  // Upstream image models cap prompts at 800 chars (422 string_too_long);
  // user prompt is first in the enhanced text, so trimming the tail is safe.
  const enhancedRaw = enhanceImagePrompt(englishPrompt, Boolean(inputImage), plan.intent === "reference" ? "reference" : plan.intent === "generate" ? "generate" : "edit", aspect);
  const enhanced = enhancedRaw.length <= 790 ? enhancedRaw : enhancedRaw.slice(0, 790).replace(/\s+\S*$/, "");
  // --- Image Engine V2: edit-intent classifier + binary mask ---
  const editIntent: EditIntent = classifyEditIntent(englishPrompt, {
    hasInputImage: Boolean(inputImage), maskKind, hasAspect: Boolean(aspect),
  });
  let maskBuf: Buffer | null = null;
  let maskCoverage: number | null = null;
  if (maskImage) {
    const raw = Buffer.from(maskImage.slice(maskImage.indexOf(",") + 1), "base64");
    const stats = await maskStats(raw);
    if (stats.valid) { maskBuf = raw; maskCoverage = stats.coverage; }
    else console.error(`[menova-ai-image] mask rejected: ${stats.reason} coverage=${stats.coverage}`);
  }
  const useMask = Boolean(maskBuf) && maskCompositeApplies(editIntent.kind) && !aspect;
  const adaptCtx = { mode: (inputImage ? "edit" : "generate") as "edit" | "generate", intent: editIntent.kind, hasMask: useMask };
  // Structured provider attempts (latency + failure kind), admin-only.
  // Providers run sequentially, so one in-flight attempt clock is exact.
  const providerAttempts: ProviderAttempt[] = [];
  let currentAttempt: { provider: ImageProviderId; model: string; startedAt: number } =
    { provider: "pollinations", model: "flux", startedAt: Date.now() };
  const beginAttempt = (provider: ImageProviderId, model: string) => {
    currentAttempt = { provider, model, startedAt: Date.now() };
  };
  const adapt = (provider: ImageProviderId, model: string) => {
    beginAttempt(provider, model);
    return adaptPromptForProvider(provider, enhanced, adaptCtx);
  };
  const pollUrl = (model: string) =>
    `https://image.pollinations.ai/prompt/${encodeURIComponent(adaptPromptForProvider("pollinations", enhanced, adaptCtx).prompt)}?width=${genW}&height=${genH}&seed=${seed()}${model ? `&model=${model}` : ""}&nologo=true&enhance=true&referrer=menovabuilds.vercel.app&_=${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const attempts: string[] = [];
  const logFail = (provider: string, status: unknown, detail = "") => {
    // Strip base64 blobs (provider artifacts) from attempt logs:
    // they polluted ai_events/admin tracking and hid the real
    // finishReason (seen 2026-12-22/23). Short words like
    // "flagged" survive, so safety detection below still works.
    const clean = detail.replace(/[A-Za-z0-9+/=_-]{40,}/g, "<b64>");
    attempts.push(`${provider}:${status}${clean ? " " + clean.slice(0, 120) : ""}`);
    providerAttempts.push({
      provider: currentAttempt.provider, model: currentAttempt.model,
      operation: inputImage ? (editIntent.kind === "background-remove" ? "background-remove" : "edit") : "generate",
      ok: false, status: String(status),
      latencyMs: Date.now() - currentAttempt.startedAt,
      failureKind: classifyFailure(status, clean),
      detail: clean.slice(0, 160),
    });
    currentAttempt = { ...currentAttempt, startedAt: Date.now() };
    console.error(`[menova-ai-image] ${provider} failed status=${status} ${clean}`.slice(0, 400));
  };
  const engineLine = (composited: boolean) =>
    engineLogLine({ intent: editIntent, maskCoverage: useMask ? maskCoverage : null, maskComposited: composited, attempts: providerAttempts });
  const recordWin = () => {
    providerAttempts.push({
      provider: currentAttempt.provider, model: currentAttempt.model,
      operation: inputImage ? (editIntent.kind === "background-remove" ? "background-remove" : "edit") : "generate",
      ok: true, status: "200", latencyMs: Date.now() - currentAttempt.startedAt, failureKind: "ok",
    });
  };

  async function success(buf: Buffer, crop: boolean): Promise<NextResponse | null> {
    // Quality Control gate: reject bad images so the engine retries
    // the next provider instead of showing them.
    const qc = await qualityControlImage(buf);
    if (!qc.ok) { logFail("qc", qc.reasons.join(","), `${qc.width}x${qc.height} ${qc.format} ${qc.bytes}B`); return null; }
    let out: Buffer = buf;
    let wasCropped = !crop;
    if (crop) {
      try { out = await cropWatermark(buf); wasCropped = true; } catch { wasCropped = false; }
    }
    // Exact-ratio guarantee: some providers ignore width/height and
    // return square (and the watermark crop above shifts the ratio),
    // so cover-crop to the requested output size. The prompt asks
    // for centred subject + safe margins so this crop is safe.
    if (aspect) {
      try {
        out = await sharp(out)
          .resize(aspect.width, aspect.height, { fit: "cover", position: "centre" })
          .jpeg({ quality: 94 })
          .toBuffer();
      } catch { /* keep provider image rather than fail the request */ }
    }
    // Mask guarantee: outside the drawn mask the delivered pixels
    // are the ORIGINAL's, whichever provider produced the edit.
    let maskComposited = false;
    if (useMask && maskBuf && inputImage) {
      try {
        const origBuf = Buffer.from(inputImage.slice(inputImage.indexOf(",") + 1), "base64");
        out = await compositeOutsideMask(origBuf, out, maskBuf);
        maskComposited = true;
      } catch { /* keep provider result rather than fail the edit */ }
    }
    recordWin();
    const quota = await incrementAiUsage();
    await logAiEvent({ userId, userEmail, kind: "image", prompt, provider: "primary", success: true, error: `${qcLogLine(plan, qc)}${aspect ? ` aspect:${aspect.label}->${aspect.width}x${aspect.height}` : ""} ${engineLine(maskComposited)}`.slice(0,900), latencyMs: Date.now() - startedAt });
    console.log(`[menova-ai-image] ${engineLine(maskComposited)}`);
    return NextResponse.json({ image: `data:image/jpeg;base64,${out.toString("base64")}`, cropped: wasCropped, aspect: aspect ? { label: aspect.label, ratio: aspect.ratio, width: aspect.width, height: aspect.height } : null, quota, meta: { editIntent: editIntent.kind, maskApplied: maskComposited, maskCoverage: useMask ? maskCoverage : null } });
  }

  async function successPng(buf: Buffer): Promise<NextResponse | null> {
    const qc = await qualityControlImage(buf);
    if (!qc.ok) { logFail("qc", qc.reasons.join(","), `${qc.width}x${qc.height} ${qc.format} ${qc.bytes}B`); return null; }
    recordWin();
    const quota = await incrementAiUsage();
    await logAiEvent({ userId, userEmail, kind: "image", prompt, provider: "primary", success: true, error: `${qcLogLine(plan, qc)} ${engineLine(false)}`.slice(0,900), latencyMs: Date.now() - startedAt });
    return NextResponse.json({ image: `data:image/png;base64,${buf.toString("base64")}`, cropped: true, quota, meta: { editIntent: editIntent.kind, maskApplied: false, maskCoverage: null } });
  }

  try {
    // Background removal special case
    if (inputImage && /remove (the )?background|background remove|transparent background|bg remove/i.test(englishPrompt)) {
      const b64in = inputImage.slice(inputImage.indexOf(",") + 1);
      if (process.env.BRIA_API_TOKEN) {
        beginAttempt("bria-rmbg", "remove_background");
        try {
          const res = await fetch("https://engine.prod.bria-api.com/v2/image/edit/remove_background", { method: "POST", headers: { "Content-Type": "application/json", api_token: process.env.BRIA_API_TOKEN }, body: JSON.stringify({ image: b64in, sync: true }), signal: AbortSignal.timeout(45000) });
          if (res.ok) { const d:any = await res.json().catch(()=>null); const url = d?.result?.image_url || d?.result?.url || d?.image_url;
            if (url) { const ir = await fetch(url); if (ir.ok) { const r = await successPng(Buffer.from(await ir.arrayBuffer()));; if (r) return r; } }
            logFail("bria-rmbg","no-url",JSON.stringify(d).slice(0,150));
          } else logFail("bria-rmbg",res.status,(await res.text().catch(()=>"")).slice(0,200));
        } catch(e){ logFail("bria-rmbg","exception",e instanceof Error?e.message:String(e)); }
      } else logFail("bria-rmbg","no-token");
      // fall through to edit models with explicit transparent instruction
    }
    // Edit path: attached image + edit request via the identity-preserving
    // edit model (BRIA above for background removal). Never silently
    // generate an unrelated new image instead of editing.
    if (inputImage) {
      // Cloudflare FLUX.2 klein edit first (Fahim's choice): real uploads
      // work via multipart input_image_0 (<512px input, 1024 output).
      // SD1.5 img2img returned 403 (account not allowed) and NVIDIA
      // Kontext/flux.1 returned 410 EOL (ai_events 2026-12-22), removed.
      if (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN) {
        const inBuf = Buffer.from(inputImage.slice(inputImage.indexOf(",") + 1), "base64");
        const meta = await sharp(inBuf).metadata().catch(() => null);
        const iw = meta?.width || 512, ih = meta?.height || 512;
        const scale = Math.min(1, 511 / Math.max(iw, ih));
        const resized = await sharp(inBuf).resize(Math.max(64, Math.round(iw * scale)), Math.max(64, Math.round(ih * scale))).png().toBuffer().catch(() => inBuf);
        const resizedMask = useMask && maskBuf
          ? await maskPngAt(maskBuf, Math.max(64, Math.round(iw * scale)), Math.max(64, Math.round(ih * scale))).catch(() => null)
          : null;
        for (const model of ["flux-2-klein-4b", "flux-2-klein-9b"]) {
          try {
            const form = new FormData();
            form.append("prompt", adapt("cloudflare-flux2-edit", model).prompt);
            form.append("input_image_0", new Blob([resized], { type: "image/png" }), "input.png");
            // Binary mask alongside the original (white = edit area).
            if (resizedMask) form.append("input_image_1", new Blob([resizedMask], { type: "image/png" }), "mask.png");
            form.append("width", String(genW)); form.append("height", String(genH));
            const res = await fetch(
              `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/${model}`,
              { method: "POST", headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` }, body: form, signal: AbortSignal.timeout(50000) },
            );
            if (res.ok) {
              const ct = res.headers.get("content-type") || "";
              let raw: Buffer | null = null;
              if (ct.startsWith("image/")) raw = Buffer.from(await res.arrayBuffer());
              else { const d:any = await res.json().catch(()=>null); const b64=d?.result?.image||d?.image; if (b64) raw=Buffer.from(b64,"base64"); }
              if (raw && raw.length>0 && raw.length<=8*1024*1024 && !(await isBusyPlaceholder(raw)))
                { const r = await success(await sharp(raw).jpeg({quality:94}).toBuffer().catch(()=>raw), false); if (r) return r; }
              logFail(`cf-${model}`,"no-image",ct);
            } else logFail(`cf-${model}`,res.status,(await res.text().catch(()=>"")).slice(0,250));
          } catch(e){ logFail(`cf-${model}`,"exception",e instanceof Error?e.message:String(e)); }
        }
        // Legacy SD-family img2img fallbacks (may 403/410, logged)
        for (const model of ["@cf/lykon/dreamshaper-8-lcm","@cf/stabilityai/stable-diffusion-xl-base-1.0"]) {
          const sdAdapted = adapt("cloudflare-sd", model.split("/").pop() || model);
          try {
            const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${model}`,
              { method:"POST", headers:{Authorization:`Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,"Content-Type":"application/json"},
                body: JSON.stringify({prompt:sdAdapted.prompt,negative_prompt:sdAdapted.negativePrompt,image_b64:resized.toString("base64"),width:Math.round(768*Math.min(1,genW/genH)/64)*64,height:Math.round(768*Math.min(1,genH/genW)/64)*64,strength:0.55,guidance:8,num_steps:20,seed:seed()}),
                signal: AbortSignal.timeout(50000)});
            if (res.ok) { const raw=Buffer.from(await res.arrayBuffer());
              if (raw.length>0 && raw.length<=8*1024*1024 && !(await isBusyPlaceholder(raw)))
                { const r = await success(await sharp(raw).jpeg({quality:94}).toBuffer().catch(()=>raw),false); if (r) return r; }
              logFail(`cf-${model.split("/").pop()}`,"no-image",`${raw.length}`);
            } else logFail(`cf-${model.split("/").pop()}`,res.status,(await res.text().catch(()=>"")).slice(0,200));
          } catch(e){ logFail(`cf-${model.split("/").pop()}`,"exception",e instanceof Error?e.message:String(e)); }
        }
      }
      // Real-upload edit fallback (NVIDIA Kontext preview rejects user
      // uploads). Gated by env keys Fahim adds in Vercel; provider names
      // never reach the UI.
      if (process.env.POLLINATIONS_API_KEY) {
        try {
          const mime = inputImage.slice(5, inputImage.indexOf(";")) || "image/png";
          const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
          const form = new FormData();
          form.append("image", new Blob([Buffer.from(inputImage.slice(inputImage.indexOf(",") + 1), "base64")], { type: mime }), `input.${ext}`);
          form.append("prompt", adapt("pollinations-edit", "kontext").prompt);
          // OpenAI-style binary mask field (white/transparent = edit).
          if (useMask && maskBuf) form.append("mask", new Blob([new Uint8Array(maskBuf)], { type: "image/png" }), "mask.png");
          form.append("model", "kontext");
          form.append("size", `${genW}x${genH}`);
          const res = await fetch("https://gen.pollinations.ai/v1/images/edits", {
            method: "POST",
            headers: { Authorization: `Bearer ${process.env.POLLINATIONS_API_KEY}` },
            body: form,
            signal: AbortSignal.timeout(55000),
          });
          if (res.ok) {
            const ct = res.headers.get("content-type") || "";
            let raw: Buffer | null = null;
            if (ct.startsWith("image/")) raw = Buffer.from(await res.arrayBuffer());
            else {
              const data = (await res.json().catch(() => null)) as any;
              const b64 = data?.data?.[0]?.b64_json || data?.b64_json || data?.image;
              if (typeof b64 === "string" && b64.length > 100) raw = Buffer.from(b64.replace(/^data:image\/\w+;base64,/, ""), "base64");
            }
            if (raw && raw.length > 0 && raw.length <= 8 * 1024 * 1024 && !(await isBusyPlaceholder(raw))) {
              { const r = await success(await sharp(raw).jpeg({ quality: 94 }).toBuffer().catch(() => raw), false); if (r) return r; }
            }
            logFail("edit-api", "no-image", ct);
          } else logFail("edit-api", res.status, (await res.text().catch(() => "")).slice(0, 250));
        } catch (e) { logFail("edit-api", "exception", e instanceof Error ? e.message : String(e)); }
      }
      // Optional Gemini image-edit fallback (only if AI_API_KEY set);
      // primary edit stays Cloudflare above. Provider name never in UI.
      if (process.env.AI_API_KEY) {
        try {
          const mime = inputImage.slice(5, inputImage.indexOf(";")) || "image/png";
          const imgModel = process.env.AI_IMAGE_MODEL || "gemini-2.5-flash-image";
          const gemAdapted = adapt("gemini-image", imgModel);
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${imgModel}:generateContent`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.AI_API_KEY },
            body: JSON.stringify({ contents: [{ parts: [{ text: gemAdapted.prompt }, { inlineData: { mimeType: mime, data: inputImage.slice(inputImage.indexOf(",") + 1) } }, ...(useMask && maskBuf ? [{ inlineData: { mimeType: "image/png", data: maskBuf.toString("base64") } }] : [])] }], generationConfig: { responseModalities: ["IMAGE"], ...(aspect && ["1:1","16:9","9:16","4:3","3:4","3:2","2:3","4:5","5:4","21:9"].includes(aspect.label) ? { imageConfig: { aspectRatio: aspect.label } } : {}) } }),
            signal: AbortSignal.timeout(30000),
          });
          if (res.ok) {
            const d:any = await res.json().catch(()=>null);
            const parts = d?.candidates?.[0]?.content?.parts || [];
            const b64 = parts.find((x:any)=>x?.inlineData?.data)?.inlineData?.data;
            if (b64) { const raw=Buffer.from(b64,"base64");
              if (raw.length>0 && raw.length<=8*1024*1024 && !(await isBusyPlaceholder(raw)))
                { const r = await success(await sharp(raw).jpeg({quality:94}).toBuffer().catch(()=>raw),false); if (r) return r; }
              logFail("edit-fallback","bad-image",`${raw.length}`);
            } else logFail("edit-fallback","no-image",JSON.stringify(d).slice(0,200));
          } else logFail("edit-fallback",res.status,(await res.text().catch(()=>"")).slice(0,250));
        } catch(e){ logFail("edit-fallback","exception",e instanceof Error?e.message:String(e)); }
      }
      const flagged = /flagged|safety|nsfw|content[_ -]?(filter|policy|moderation)|moderation|blocked|inappropriate|nudity|explicit/i.test(attempts.join(" | "));
      await logAiEvent({ userId, userEmail, kind: "error", prompt, provider: "none", success: false, error: `image edit ${flagged ? "flagged" : "unavailable"}; ${engineLine(false)}`.slice(0,900), latencyMs: Date.now() - startedAt });
      if (flagged) {
        return NextResponse.json({ error: "edit_flagged", reply: "This image was flagged by safety filter, try another image", quota: await getAiQuota() }, { status: 422 });
      }
      return NextResponse.json({ error: "edit_unavailable", reply: "Sorry, I could not edit that image right now. Please try again in a little while.", quota: await getAiQuota() }, { status: 502 });
    }

    // 0) NVIDIA NIM FLUX.3 klein first, then FLUX.2 klein-4b.
    //    flux.1-dev/schnell/kontext returned 410 EOL 2026-12-06.
    //    Server-side only; provider name never reaches UI.
    if (process.env.NVIDIA_API_KEY) {
      for (const cfg of [
        { model: "flux-3-image-klein", steps: 16, cfg_scale: 3.5, timeout: 55000 },
        { model: "flux.2-klein-4b", steps: 4, cfg_scale: 1, timeout: 45000 },
      ]) {
        try {
          const res = await fetch(`https://ai.api.nvidia.com/v1/genai/black-forest-labs/${cfg.model}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${process.env.NVIDIA_API_KEY}` },
            // No seed: klein endpoints reject it (422 extra_forbidden).
            body: JSON.stringify({ prompt: adapt("nvidia-flux", cfg.model).prompt, width: genW, height: genH, steps: cfg.steps, cfg_scale: cfg.cfg_scale, samples: 1 }),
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
                { const r = await success(jpeg, false); if (r) return r; }
              }
              logFail(`nim-${cfg.model}`, "bad-image", `${raw.length}`);
            } else logFail(`nim-${cfg.model}`, "no-image", `finishReason=${art?.finishReason || "none"} b64len=${b64 ? b64.length : 0}`);
          } else logFail(`nim-${cfg.model}`, res.status, (await res.text().catch(() => "")).slice(0, 250));
        } catch (e) { logFail(`nim-${cfg.model}`, "exception", e instanceof Error ? e.message : String(e)); }
      }
    }

    // 0b) Cloudflare Workers AI (flux-1-schnell, max steps) when configured.
    //     This model takes no width/height (fixed square output), so a
    //     requested aspect is applied by the cover-crop in success().
    const cfAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
    const cfToken = process.env.CLOUDFLARE_API_TOKEN;
    if (cfAccount && cfToken) {
      try {
        const res = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${cfAccount}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfToken}` },
            body: JSON.stringify({ prompt: adapt("cloudflare-schnell", "flux-1-schnell").prompt, steps: 8 }),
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
              { const r = await success(jpeg, false); if (r) return r; }
            }
            logFail("cloudflare-image", "bad-image", `${raw.length}`);
          } else logFail("cloudflare-image", "no-image", JSON.stringify(data).slice(0, 200));
        } else logFail("cloudflare-image", res.status, (await res.text().catch(() => "")).slice(0, 250));
      } catch (e) { logFail("cloudflare-image", "exception", e instanceof Error ? e.message : String(e)); }
    }

    // 2) + 3) Free image service, flux then turbo. Its free tier allows
    //    ~1 image/45s per network and server egress IPs are shared, so a
    //    402 here is common — fall through fast instead of long retries.
    for (const model of ["flux", "", "turbo"]) {
      beginAttempt("pollinations", model || "default");
      try {
        const res = await fetch(pollUrl(model), { signal: AbortSignal.timeout(20000) });
        if (res.ok && (res.headers.get("content-type") || "").startsWith("image/")) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 0 && buf.length <= 8 * 1024 * 1024) {
            if (await isBusyPlaceholder(buf)) { logFail(`pollinations-${model}`, "busy-placeholder", `${buf.length}`); continue; }
            { const r = await success(buf, true); if (r) return r; }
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
          body: JSON.stringify({ inputs: adapt("hf-flux", "FLUX.1-dev").prompt, parameters: { num_inference_steps: 28, guidance_scale: 3.5, width: genW, height: genH } }),
          signal: AbortSignal.timeout(45000),
        });
        if (res.ok && (res.headers.get("content-type") || "").startsWith("image/")) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 0 && !(await isBusyPlaceholder(buf))) {
            const jpeg = await sharp(buf).jpeg({ quality: 94 }).toBuffer().catch(() => buf);
            { const r = await success(jpeg, false); if (r) return r; }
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
    await logAiEvent({ userId, userEmail, kind: "image", prompt, provider: "fallback", success: true, error: `server providers busy; browser fallback used; ${engineLine(false)}`.slice(0,900), latencyMs: Date.now() - startedAt });
    return NextResponse.json({
      image: pollUrl("flux"),
      fallbackUrls: [pollUrl("flux"), pollUrl(""), pollUrl("turbo")],
      cropped: false,
      aspect: aspect ? { label: aspect.label, ratio: aspect.ratio, width: aspect.width, height: aspect.height } : null,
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
