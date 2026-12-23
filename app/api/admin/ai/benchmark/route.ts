import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { runBenchmark } from "@/lib/ai-benchmark";
import { logSecurityEvent } from "@/lib/security-events";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Admin-only automated benchmark: memory, isolation, injection,
 *  corroboration/source metadata, deletion, latency — pass/fail
 *  with evidence, persisted to benchmark_runs. */
export async function POST() {
  if (!(await isAdmin())) {
    void logSecurityEvent({
      eventType: "admin_denied", severity: "high",
      route: "/api/admin/ai/benchmark",
      reason: "benchmark run attempted without admin session",
    });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const run = await runBenchmark();
  return NextResponse.json({ benchmark: run });
}
