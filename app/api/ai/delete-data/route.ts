import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { logSecurityEvent } from "@/lib/security-events";
import { runDeletion, deletionReply, parseDeletionScope } from "@/lib/ai-deletion";

export const dynamic = "force-dynamic";

/** Menova AI deletion workflow endpoint: authenticated user requests
 *  deletion of their Menova AI data (scope "all") or personal memory
 *  only (scope "memory"). Auth is verified server-side against
 *  Supabase Auth; success is returned only after counts verify zero
 *  and the audit log is written (lib/ai-deletion.ts). */
export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^bearer\s+/i, "").trim();
  const sb = getSupabase();
  let userId = "", userEmail = "";
  if (token && sb) {
    try {
      const { data, error } = await sb.auth.getUser(token);
      if (!error && data?.user?.id) { userId = data.user.id; userEmail = data.user.email || ""; }
    } catch { /* unauthenticated */ }
  }
  if (!userId) {
    void logSecurityEvent({ eventType: "auth_failure", severity: "high", route: "/api/ai/delete-data", reason: "deletion attempted without valid login" });
    return NextResponse.json({ error: "login_required", ok: false }, { status: 401 });
  }
  const b = (await req.json().catch(() => ({}))) as { scope?: string; confirm?: boolean };
  if (b.confirm !== true) {
    return NextResponse.json({ error: "confirmation_required", ok: false }, { status: 400 });
  }
  // Scope must be EXPLICIT ("all" | "memory") — never default a
  // missing/unknown scope to a full deletion.
  const scope = parseDeletionScope(b.scope);
  if (!scope) {
    return NextResponse.json({ error: "scope_required", ok: false, detail: 'scope must be explicitly "all" or "memory"' }, { status: 400 });
  }
  const r = await runDeletion({ userId, userEmail, scope, authVerified: true, requestedVia: "api" });
  return NextResponse.json(
    {
      ok: r.ok, verified: r.verified, scope: r.scope, auditId: r.auditId,
      clientClear: r.clientClear, countsBefore: r.countsBefore, countsAfter: r.countsAfter,
      steps: r.steps, reply: deletionReply(r, "en"),
    },
    { status: r.ok ? 200 : 500 },
  );
}
