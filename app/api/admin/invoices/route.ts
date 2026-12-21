import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Admin invoice persistence. Service-role only, after admin session check.
 *  Tables: public.invoices + public.admin_settings (RLS locked, no public
 *  access). The service key never reaches the browser. */
function svc() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const num = (v: unknown) => { const n = parseFloat(String(v ?? "")); return Number.isFinite(n) ? n : 0; };

type InvoiceData = Record<string, unknown> & {
  id?: string; invoiceNo?: string; clientName?: string; currency?: string;
  items?: { price?: string; qty?: string }[]; taxPct?: string; discount?: string;
  bankName?: string; accountName?: string; accountNumber?: string;
};

function totalOf(d: InvoiceData): number {
  const subtotal = (d.items ?? []).reduce((s, it) => s + num(it.price) * num(it.qty), 0);
  const discount = Math.min(num(d.discount), subtotal);
  return subtotal - discount + (subtotal - discount) * (num(d.taxPct) / 100);
}

async function savePaymentDefault(sb: NonNullable<ReturnType<typeof svc>>, d: InvoiceData) {
  const value = {
    bankName: String(d.bankName || ""), accountName: String(d.accountName || ""),
    accountNumber: String(d.accountNumber || ""),
  };
  if (!value.bankName && !value.accountName && !value.accountNumber) return;
  await sb.from("admin_settings").upsert(
    { key: "invoice_payment_info", value, updated_at: new Date().toISOString() },
    { onConflict: "key" },
  );
}

async function upsertInvoice(sb: NonNullable<ReturnType<typeof svc>>, d: InvoiceData) {
  const row = {
    invoice_no: String(d.invoiceNo || ""), client_name: String(d.clientName || ""),
    data: d, total: totalOf(d), currency: String(d.currency || "৳"),
    updated_at: new Date().toISOString(),
  };
  const q = d.id && UUID.test(d.id)
    ? sb.from("invoices").update(row).eq("id", d.id)
    : sb.from("invoices").insert(row);
  const { data, error } = await q.select().single();
  if (error) throw error;
  // Keep the stored jsonb id in sync with the row id.
  const invoice = { ...(data.data as InvoiceData), id: data.id };
  if ((data.data as InvoiceData)?.id !== data.id) {
    await sb.from("invoices").update({ data: invoice }).eq("id", data.id);
  }
  return invoice;
}

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sb = svc();
  if (!sb) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not set in Vercel — invoices cannot be saved to Supabase yet." }, { status: 503 });
  const [invoices, setting] = await Promise.all([
    sb.from("invoices").select("*").order("created_at", { ascending: false }),
    sb.from("admin_settings").select("value").eq("key", "invoice_payment_info").maybeSingle(),
  ]);
  if (invoices.error) return NextResponse.json({ error: "Invoices table not ready. " + invoices.error.message }, { status: 503 });
  return NextResponse.json({
    invoices: (invoices.data ?? []).map((r) => ({ ...(r.data as InvoiceData), id: r.id })),
    paymentInfo: setting.data?.value ?? null,
  });
}

export async function POST(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sb = svc();
  if (!sb) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not set in Vercel — invoices cannot be saved to Supabase yet." }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(b.action || "");
  try {
    if (action === "save") {
      const invoice = await upsertInvoice(sb, (b.invoice ?? {}) as InvoiceData);
      await savePaymentDefault(sb, invoice as InvoiceData);
      return NextResponse.json({ invoice });
    }
    if (action === "import") {
      const list = Array.isArray(b.invoices) ? (b.invoices as InvoiceData[]) : [];
      const imported = [];
      for (const d of list) imported.push(await upsertInvoice(sb, { ...d, id: undefined }));
      if (imported.length) await savePaymentDefault(sb, imported[0] as InvoiceData);
      return NextResponse.json({ invoices: imported });
    }
    if (action === "delete") {
      if (!b.id || !UUID.test(String(b.id))) return NextResponse.json({ error: "id required" }, { status: 400 });
      const { error } = await sb.from("invoices").delete().eq("id", b.id);
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }
    if (action === "set_payment_info") {
      await savePaymentDefault(sb, (b.paymentInfo ?? {}) as InvoiceData);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Invoice operation failed" }, { status: 500 });
  }
}
