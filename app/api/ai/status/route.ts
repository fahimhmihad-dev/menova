import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Menova AI provider diagnostic: booleans only, never keys or
 *  provider/model names. primaryConfigured = primary text provider
 *  key present; imageConfigured = dedicated image provider present. */
export async function GET() {
  return NextResponse.json({
    primaryConfigured: Boolean(process.env.NVIDIA_API_KEY),
    fallbackConfigured: Boolean(process.env.AI_API_KEY),
    imageConfigured: Boolean(
      process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN,
    ),
  });
}
