import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Admin client-portal operations. Service-role only, after admin session
 *  check. The service key never reaches the browser. */
function svc() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

async function notify(sb: NonNullable<ReturnType<typeof svc>>, ownerId: string, title: string, body: string, kind = "update") {
  await sb.from("notifications").insert({ owner_id: ownerId, title, body, kind });
  // Optional email via Resend when configured; silently skip otherwise.
  const key = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM;
  if (!key || !from) return;
  try {
    const { data } = await sb.from("profiles").select("email").eq("id", ownerId).single();
    if (!data?.email) return;
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [data.email], subject: `Menova: ${title}`, text: `${body}\n\nSee details in your Menova client portal.` }),
    });
  } catch { /* email is best-effort */ }
}

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sb = svc();
  if (!sb) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not set in Vercel" }, { status: 503 });
  const [profiles, projects, payments, tickets, messages, files, feedback] = await Promise.all([
    sb.from("profiles").select("*").order("created_at", { ascending: false }),
    sb.from("projects").select("*").order("created_at", { ascending: false }),
    sb.from("payments").select("*").order("paid_at", { ascending: false }),
    sb.from("tickets").select("*").order("updated_at", { ascending: false }),
    sb.from("ticket_messages").select("*").order("created_at", { ascending: true }),
    sb.from("files").select("*").order("created_at", { ascending: false }),
    sb.from("project_feedback").select("*").order("created_at", { ascending: false }),
  ]);
  const err = [profiles, projects, payments, tickets, messages, files, feedback].find((r) => r.error);
  if (err?.error) return NextResponse.json({ error: "Portal tables not ready — run supabase/schema.sql. " + err.error.message }, { status: 503 });
  return NextResponse.json({
    profiles: profiles.data ?? [], projects: projects.data ?? [], payments: payments.data ?? [],
    tickets: tickets.data ?? [], messages: messages.data ?? [], files: files.data ?? [], feedback: feedback.data ?? [],
  });
}

export async function POST(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sb = svc();
  if (!sb) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not set in Vercel" }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(b.action || "");
  try {
    if (action === "save_project") {
      const p = b.project as Record<string, unknown>;
      if (!p?.owner_id) return NextResponse.json({ error: "owner_id required" }, { status: 400 });
      const row = { ...p, updated_at: new Date().toISOString() };
      const q = p.id ? sb.from("projects").update(row).eq("id", p.id) : sb.from("projects").insert(row);
      const { data, error } = await q.select().single();
      if (error) throw error;
      await notify(sb, String(p.owner_id), "Project updated", `Your project is now at the ${data.stage} stage.${data.next_step ? " Next: " + data.next_step : ""}`, "project");
      return NextResponse.json({ project: data });
    }
    if (action === "record_payment") {
      const { data, error } = await sb.from("payments").insert({
        project_id: b.project_id, owner_id: b.owner_id, amount: Number(b.amount),
        method: b.method || null, note: b.note || null, paid_at: b.paid_at || new Date().toISOString().slice(0, 10),
      }).select().single();
      if (error) throw error;
      await notify(sb, String(b.owner_id), "Payment recorded", `We recorded your payment of ৳${Number(b.amount).toLocaleString("en-IN")}. Thank you!`, "payment");
      return NextResponse.json({ payment: data });
    }
    if (action === "delete_payment") {
      const { error } = await sb.from("payments").delete().eq("id", b.id);
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }
    if (action === "reply_ticket") {
      const { data, error } = await sb.from("ticket_messages").insert({
        ticket_id: b.ticket_id, owner_id: b.owner_id, sender: "admin", body: String(b.body || ""),
      }).select().single();
      if (error) throw error;
      await sb.from("tickets").update({ status: "replied", updated_at: new Date().toISOString() }).eq("id", b.ticket_id);
      await notify(sb, String(b.owner_id), "Support replied", "Menova support replied to your ticket.", "support");
      return NextResponse.json({ message: data });
    }
    if (action === "set_ticket_status") {
      const { error } = await sb.from("tickets").update({ status: b.status, updated_at: new Date().toISOString() }).eq("id", b.ticket_id);
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }
    if (action === "deliverable") {
      // Admin uploads deliverable into client's folder via signed upload URL flow:
      // client (admin UI) sends base64 for small files (<=8MB) to keep it simple.
      const ownerId = String(b.owner_id || ""), name = String(b.name || "file");
      const base64 = String(b.base64 || "");
      if (!ownerId || !base64) return NextResponse.json({ error: "owner_id and file required" }, { status: 400 });
      const buf = Buffer.from(base64, "base64");
      if (buf.length > 8 * 1024 * 1024) return NextResponse.json({ error: "File too large (max 8MB)" }, { status: 400 });
      const safe = name.replace(/[^\w.\- ]+/g, "_");
      const path = `${ownerId}/${Date.now()}-${safe}`;
      const { error: upErr } = await sb.storage.from("menova-files").upload(path, buf, { contentType: String(b.mime || "application/octet-stream") });
      if (upErr) throw upErr;
      const { data, error } = await sb.from("files").insert({
        project_id: b.project_id || null, owner_id: ownerId, name, path,
        size: buf.length, mime: b.mime || null, source: "menova",
      }).select().single();
      if (error) throw error;
      await notify(sb, ownerId, "New file from Menova", `"${name}" is ready to download in your portal Files.`, "file");
      return NextResponse.json({ file: data });
    }
    if (action === "notify") {
      await notify(sb, String(b.owner_id), String(b.title || "Update"), String(b.body || ""), String(b.kind || "update"));
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
