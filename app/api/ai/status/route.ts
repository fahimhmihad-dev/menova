import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Menova AI provider diagnostic: booleans only, never keys or
 *  provider/model names. Primary = Gemini (AI_API_KEY), fallback =
 *  NVIDIA; image generation stays NVIDIA/Cloudflare. */
export async function GET() {
  return NextResponse.json({
    primaryConfigured: Boolean(process.env.AI_API_KEY),
    fallbackConfigured: Boolean(process.env.NVIDIA_API_KEY),
    visionConfigured: Boolean(process.env.AI_API_KEY || process.env.NVIDIA_API_KEY),
    imageConfigured: Boolean(
      process.env.NVIDIA_API_KEY ||
        (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN),
    ),
  });
}
