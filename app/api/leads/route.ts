import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { addLead, deleteLead, listLeads } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, string>;
  const kind = ["newsletter", "signup", "contact"].includes(b.kind) ? (b.kind as "newsletter" | "signup" | "contact") : "contact";
  if (!b.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) {
    return NextResponse.json({ error: "Valid email required" }, { status: 400 });
  }
  try {
    await addLead({ kind, name: b.name || undefined, email: b.email, phone: b.phone || undefined, message: b.message || undefined, plan: b.plan || undefined });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ leads: await listLeads() });
}

export async function DELETE(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  await deleteLead(id);
  return NextResponse.json({ ok: true });
}
