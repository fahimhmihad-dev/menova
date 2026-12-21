import { NextResponse } from "next/server";
import { getAiQuota } from "@/lib/ai-usage";

export const dynamic = "force-dynamic";

/** Live Menova AI daily quota (our tracked estimate vs Google's limit). */
export async function GET() {
  const quota = await getAiQuota();
  return NextResponse.json(quota, {
    headers: { "Cache-Control": "no-store" },
  });
}
