import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { logAiEvent } from "@/lib/ai-events";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Menova AI video generation (async).
 *  POST {prompt} -> {job} opaque handle; GET ?job= -> {status, video?}
 *  Providers tried in order, names never reach the UI:
 *  1. NVIDIA Cosmos text-to-world via NVCF async gateway (free key;
 *     some accounts are gated/retired — failures are logged honestly)
 *  2. Pollinations video (only if POLLINATIONS_API_KEY with balance)
 *  Cloudflare Workers AI has no free text-to-video model, so it is
 *  not in the chain. */

async function authUser(req: Request) {
  const h = req.headers.get("authorization") || "";
  const token = h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : "";
  const sb = getSupabase();
  if (!token || !sb) return null;
  try {
    const { data, error } = await sb.auth.getUser(token);
    if (!error && data?.user?.id) return { id: data.user.id, email: data.user.email || "" };
  } catch { /* fall through */ }
  return null;
}

// Correct hosted prefix is /v1/cosmos/nvidia/<model> (not /v1/genai/).
// cosmos3-nano is the current free hosted endpoint advertised on
// build.nvidia.com; older diffusion text2world routes kept as fallbacks.
// All may still 404 if the account is not provisioned for the function —
// failures are logged honestly in Admin events.
const COSMOS_ROUTES: { url: string; body: (prompt: string) => object }[] = [
  {
    url: "https://ai.api.nvidia.com/v1/cosmos/nvidia/cosmos3-nano",
    body: (prompt) => ({ model_mode: "text2video", prompt, resolution: "480_16_9", num_frames: 49, num_inference_steps: 35, fps: 24, seed: Math.floor(Math.random() * 1e9) }),
  },
  {
    url: "https://ai.api.nvidia.com/v1/cosmos/nvidia/cosmos-1.0-7b-diffusion-text2world",
    body: (prompt) => ({ prompt, seed: Math.floor(Math.random() * 1e9) }),
  },
  {
    url: "https://ai.api.nvidia.com/v1/cosmos/nvidia/cosmos-predict1-7b",
    body: (prompt) => ({ prompt, seed: Math.floor(Math.random() * 1e9) }),
  },
  {
    url: "https://ai.api.nvidia.com/v1/genai/nvidia/cosmos3-nano",
    body: (prompt) => ({ prompt, seed: Math.floor(Math.random() * 1e9) }),
  },
];

function encodeJob(provider: string, id: string) {
  return Buffer.from(JSON.stringify({ p: provider, id })).toString("base64url");
}
function decodeJob(job: string): { p: string; id: string } | null {
  try {
    const d = JSON.parse(Buffer.from(job, "base64url").toString());
    return d?.p && d?.id ? d : null;
  } catch { return null; }
}

export async function POST(req: Request) {
  const started = Date.now();
  const user = await authUser(req);
  if (!user) return NextResponse.json({ error: "login_required", reply: "Please log in to create videos with Menova AI. Sign up is free." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const prompt = String(body?.prompt || "").trim().slice(0, 800);
  if (!prompt) return NextResponse.json({ error: "no_prompt", reply: "Describe the video you want and I will create it." }, { status: 400 });

  const attempts: string[] = [];
  const key = process.env.NVIDIA_API_KEY;
  if (key) {
    for (const route of COSMOS_ROUTES) {
      try {
        const res = await fetch(route.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`,
            Accept: "application/json",
            "NVCF-POLL-SECONDS": "0",
          },
          body: JSON.stringify(route.body(prompt)),
          signal: AbortSignal.timeout(30000),
        });
        const reqId = res.headers.get("nvcf-reqid") || res.headers.get("NVCF-REQID");
        if ((res.status === 202 || res.ok) && reqId) {
          await logAiEvent({ userId: user.id, userEmail: user.email, kind: "image", prompt: `video: ${prompt}`, provider: "primary", success: true, error: `video job submitted ${route.url}`, latencyMs: Date.now() - started });
          return NextResponse.json({ job: encodeJob("nvcf", reqId), status: "pending" });
        }
        const txt = (await res.text().catch(() => "")).slice(0, 160);
        attempts.push(`${route.url}:${res.status} ${txt}`);
        // Auth/gating applies to every route; stop burning attempts.
        if (res.status === 401 || res.status === 403) break;
      } catch (e) {
        attempts.push(`${route.url}:exception ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } else attempts.push("nvidia:no-key");

  if (process.env.POLLINATIONS_API_KEY) {
    // Synchronous provider; run it in the poll step via a marker job
    // carrying the prompt so POST stays fast.
    return NextResponse.json({ job: encodeJob("pollinations", prompt), status: "pending" });
  }
  attempts.push("pollinations:no-key");

  await logAiEvent({ userId: user.id, userEmail: user.email, kind: "error", prompt: `video: ${prompt}`, provider: "none", success: false, error: `video unavailable; attempts: ${attempts.join(" | ")}`, latencyMs: Date.now() - started });
  return NextResponse.json({
    error: "video_unavailable",
    reply: "Sorry, video generation is not available right now — the video service could not accept the request. Please try again later, or ask me to create an image instead.",
  }, { status: 503 });
}

export async function GET(req: Request) {
  const user = await authUser(req);
  if (!user) return NextResponse.json({ error: "login_required" }, { status: 401 });
  const job = new URL(req.url).searchParams.get("job") || "";
  const decoded = decodeJob(job);
  if (!decoded) return NextResponse.json({ error: "bad_job", status: "error" }, { status: 400 });

  if (decoded.p === "nvcf" && process.env.NVIDIA_API_KEY) {
    try {
      const res = await fetch(`https://api.nvcf.nvidia.com/v2/nvcf/pexec/status/${encodeURIComponent(decoded.id)}`, {
        headers: { Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`, Accept: "application/json" },
        signal: AbortSignal.timeout(30000),
      });
      if (res.status === 202) return NextResponse.json({ status: "pending" });
      if (!res.ok) {
        const txt = (await res.text().catch(() => "")).slice(0, 200);
        await logAiEvent({ userId: user.id, userEmail: user.email, kind: "error", prompt: "video poll", provider: "none", success: false, error: `nvcf poll ${res.status} ${txt}` });
        return NextResponse.json({ status: "error", reply: "Sorry, the video could not be created. Please try again with a different description." });
      }
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("video") || ct.includes("octet-stream")) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 15 * 1024 * 1024) return NextResponse.json({ status: "error", reply: "The video was too large to deliver here. Please try a shorter scene." });
        return NextResponse.json({ status: "done", video: `data:video/mp4;base64,${buf.toString("base64")}` });
      }
      const d: any = await res.json().catch(() => null);
      const b64 = d?.b64_video || d?.video || d?.artifacts?.[0]?.base64 || d?.output?.video;
      if (typeof b64 === "string" && b64.length > 1000) {
        return NextResponse.json({ status: "done", video: b64.startsWith("data:") ? b64 : `data:video/mp4;base64,${b64}` });
      }
      const status = String(d?.status || "").toLowerCase();
      if (status.includes("pending") || status.includes("running") || status.includes("queued")) return NextResponse.json({ status: "pending" });
      await logAiEvent({ userId: user.id, userEmail: user.email, kind: "error", prompt: "video poll", provider: "none", success: false, error: `nvcf unknown response ${JSON.stringify(d).slice(0, 200)}` });
      return NextResponse.json({ status: "error", reply: "Sorry, the video could not be created. Please try again." });
    } catch {
      return NextResponse.json({ status: "pending" }); // transient; client keeps polling until its ceiling
    }
  }

  if (decoded.p === "pollinations" && process.env.POLLINATIONS_API_KEY) {
    try {
      const url = `https://gen.pollinations.ai/video/${encodeURIComponent(decoded.id)}?model=alibaba/wan-2.2-fast&duration=5`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${process.env.POLLINATIONS_API_KEY}` },
        signal: AbortSignal.timeout(55000),
      });
      if (!res.ok) {
        const txt = (await res.text().catch(() => "")).slice(0, 200);
        await logAiEvent({ userId: user.id, userEmail: user.email, kind: "error", prompt: `video: ${decoded.id}`, provider: "none", success: false, error: `pollinations video ${res.status} ${txt}` });
        return NextResponse.json({ status: "error", reply: "Sorry, the video could not be created right now. Please try again later." });
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 10000 || buf.length > 15 * 1024 * 1024) return NextResponse.json({ status: "error", reply: "Sorry, the video could not be created. Please try again." });
      await logAiEvent({ userId: user.id, userEmail: user.email, kind: "image", prompt: `video: ${decoded.id}`, provider: "fallback", success: true, error: "video done" });
      return NextResponse.json({ status: "done", video: `data:video/mp4;base64,${buf.toString("base64")}` });
    } catch {
      return NextResponse.json({ status: "error", reply: "Sorry, the video timed out. Please try again." });
    }
  }

  return NextResponse.json({ status: "error", reply: "Sorry, video generation is not available right now." });
}
