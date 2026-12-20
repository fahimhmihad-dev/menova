/**
 * EPS Payment Gateway — placeholder integration module.
 *
 * Fahim will supply the EPS API documentation + keys later. Until then this
 * module is env-driven and reports "not configured", so checkout shows a
 * friendly "coming soon" state instead of failing.
 *
 * TODO(Fahim/EPS docs): confirm from the official EPS documentation —
 *   1. Base URL + sandbox/production hosts        -> EPS_BASE_URL
 *   2. Auth scheme (API key / secret / signature) -> EPS_API_KEY, EPS_SECRET, EPS_MERCHANT_ID
 *   3. Create-payment endpoint path + payload     -> assumed path below, DO NOT trust it
 *   4. Verify/IPN callback format + signature     -> verifyPayment() below
 *   5. Success / fail / cancel redirect URLs      -> EPS_SUCCESS_URL etc.
 * No endpoint below is confirmed fact; they are marked TODO placeholders.
 */

export interface EpsConfig {
  baseUrl: string;
  apiKey: string;
  secret: string;
  merchantId: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
}

export function epsConfig(): EpsConfig | null {
  const { EPS_BASE_URL, EPS_API_KEY, EPS_SECRET, EPS_MERCHANT_ID } = process.env;
  if (!EPS_BASE_URL || !EPS_API_KEY || !EPS_SECRET || !EPS_MERCHANT_ID) return null;
  return {
    baseUrl: EPS_BASE_URL.replace(/\/$/, ""),
    apiKey: EPS_API_KEY,
    secret: EPS_SECRET,
    merchantId: EPS_MERCHANT_ID,
    successUrl: process.env.EPS_SUCCESS_URL || "",
    failUrl: process.env.EPS_FAIL_URL || "",
    cancelUrl: process.env.EPS_CANCEL_URL || "",
  };
}

export const epsConfigured = () => epsConfig() !== null;

export interface CreatePaymentInput {
  amountBdt: number;
  orderId: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  description: string;
}

export type CreatePaymentResult =
  | { status: "not_configured"; message: string }
  | { status: "redirect"; paymentUrl: string; transactionId?: string }
  | { status: "error"; message: string };

export async function createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
  const cfg = epsConfig();
  if (!cfg) {
    return { status: "not_configured", message: "EPS payment gateway is coming soon. Please contact us to complete your order." };
  }
  try {
    // TODO: replace path/payload/headers with the real EPS API once docs arrive.
    const res = await fetch(`${cfg.baseUrl}/TODO-confirm-from-eps-docs/create-payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        merchant_id: cfg.merchantId,
        amount: input.amountBdt,
        order_id: input.orderId,
        customer_name: input.customerName,
        customer_email: input.customerEmail,
        customer_phone: input.customerPhone,
        description: input.description,
        success_url: cfg.successUrl,
        fail_url: cfg.failUrl,
        cancel_url: cfg.cancelUrl,
        // TODO: add request signature here if EPS requires one (using EPS_SECRET).
      }),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const paymentUrl = (data.payment_url || data.redirect_url || data.url) as string | undefined;
    if (!res.ok || !paymentUrl) return { status: "error", message: "Payment could not be started. Please try again." };
    return { status: "redirect", paymentUrl, transactionId: data.transaction_id as string | undefined };
  } catch {
    return { status: "error", message: "Payment gateway unreachable. Please try again later." };
  }
}

export type VerifyPaymentResult =
  | { status: "not_configured" }
  | { status: "paid" | "failed" | "pending"; transactionId?: string; raw?: unknown }
  | { status: "error"; message: string };

export async function verifyPayment(transactionId: string): Promise<VerifyPaymentResult> {
  const cfg = epsConfig();
  if (!cfg) return { status: "not_configured" };
  try {
    // TODO: replace with the real EPS verify endpoint + signature check from docs.
    const res = await fetch(`${cfg.baseUrl}/TODO-confirm-from-eps-docs/verify-payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ merchant_id: cfg.merchantId, transaction_id: transactionId }),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { status: "error", message: "Verification failed." };
    const s = String(data.status || "").toLowerCase();
    return { status: s === "paid" || s === "success" ? "paid" : s === "failed" ? "failed" : "pending", transactionId, raw: data };
  } catch {
    return { status: "error", message: "Payment gateway unreachable." };
  }
}
