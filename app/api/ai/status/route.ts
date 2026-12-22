import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Menova AI provider diagnostic: booleans only, never keys or
 *  provider/model names. All AI features run on the primary provider
 *  key; there is no fallback provider. */
export async function GET() {
  return NextResponse.json({
    primaryConfigured: Boolean(process.env.NVIDIA_API_KEY),
    fallbackConfigured: false,
    visionConfigured: Boolean(process.env.NVIDIA_API_KEY),
    imageConfigured: Boolean(
      process.env.NVIDIA_API_KEY ||
        (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN),
    ),
  });
}
