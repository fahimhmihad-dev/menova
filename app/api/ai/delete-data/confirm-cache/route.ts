import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { logSecurityEvent } from "@/lib/security-events";
import { confirmClientCacheClear } from "@/lib/ai-deletion";

export const dynamic = "force-dynamic";

/** Client-cache clear confirmation for a full-scope deletion.
 *  The server only *signals* the device to wipe local chats,
 *  library and IndexedDB images; this endpoint records the
 *  client's actual confirmation after it wiped them and verified
 *  them absent. Auth is verified server-side and the audit row
 *  must belong to the same user (lib/ai-deletion.ts). Until this
 *  is called, the audit shows the cache step as unconfirmed. */
export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^bearer\s+/i, "").trim();
  const sb = getSupabase();
  let userId = "";
  if (token && sb) {
    try {
      const { data, error } = await sb.auth.getUser(token);
      if (!error && data?.user?.id) userId = data.user.id;
    } catch { /* unauthenticated */ }
  }
  if (!userId) {
    void logSecurityEvent({ eventType: "auth_failure", severity: "high", route: "/api/ai/delete-data/confirm-cache", reason: "cache confirmation attempted without valid login" });
    return NextResponse.json({ error: "login_required", ok: false }, { status: 401 });
  }
  const b = (await req.json().catch(() => ({}))) as {
    auditId?: string; localStorageCleared?: boolean; imagesRemaining?: number;
  };
  if (!b.auditId || typeof b.auditId !== "string") {
    return NextResponse.json({ error: "audit_id_required", ok: false }, { status: 400 });
  }
  const r = await confirmClientCacheClear({
    userId,
    auditId: b.auditId,
    localStorageCleared: b.localStorageCleared === true,
    imagesRemaining: typeof b.imagesRemaining === "number" ? b.imagesRemaining : -1,
  });
  return NextResponse.json(
    { ok: r.ok, confirmedAt: r.confirmedAt, ...(r.error ? { error: r.error } : {}) },
    { status: r.ok ? 200 : 400 },
  );
}
