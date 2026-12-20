import { NextResponse } from "next/server";
import { createPayment } from "@/lib/payments/eps";

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, string | number>;
  const amount = Number(b.amountBdt || 0);
  if (!amount || amount <= 0) return NextResponse.json({ error: "Invalid amount" }, { status: 400 });
  const result = await createPayment({
    amountBdt: amount,
    orderId: String(b.orderId || `menova-${Date.now()}`),
    customerName: String(b.name || ""),
    customerEmail: String(b.email || ""),
    customerPhone: b.phone ? String(b.phone) : undefined,
    description: String(b.description || "Menova plan"),
  });
  return NextResponse.json(result, { status: result.status === "error" ? 502 : 200 });
}
