import crypto from "node:crypto";

export type NowPaymentsEnv = "sandbox" | "production";

export function getNowPaymentsEnv(): NowPaymentsEnv {
  return process.env.NOWPAYMENTS_ENV?.toLowerCase() === "production"
    ? "production"
    : "sandbox";
}

export function getBaseUrl(env?: NowPaymentsEnv): string {
  const mode = env ?? getNowPaymentsEnv();
  return mode === "production"
    ? "https://api.nowpayments.io/v1"
    : "https://api-sandbox.nowpayments.io/v1";
}

/**
 * Recursively sorts all object keys alphabetically and serializes deterministically
 * as required by NOWPayments IPN HMAC-SHA512 signature verification.
 */
export function sortObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortObjectKeys(item));
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortObjectKeys(record[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalSortJson(payload: unknown): string {
  return JSON.stringify(sortObjectKeys(payload));
}

export function computeIpnSignature(payload: unknown, ipnSecret: string): string {
  const sortedJson = canonicalSortJson(payload);
  return crypto
    .createHmac("sha512", ipnSecret)
    .update(sortedJson)
    .digest("hex");
}

export function verifyIpnSignature(
  payload: unknown,
  signatureHeader: string | undefined,
  ipnSecret: string,
): boolean {
  if (!signatureHeader || !ipnSecret) return false;
  const cleanSig = signatureHeader.trim().toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(cleanSig)) return false;

  const expectedHex = computeIpnSignature(payload, ipnSecret).toLowerCase();
  const sigBuf = Buffer.from(cleanSig, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (sigBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expectedBuf);
}

export interface CreateInvoiceInput {
  priceAmount: number;
  orderId: string;
  orderDescription: string;
  ipnCallbackUrl: string;
  successUrl: string;
  cancelUrl: string;
}

export interface CreateInvoiceResponse {
  id: string;
  token_id?: string;
  order_id: string;
  order_description?: string;
  price_amount: number | string;
  price_currency: string;
  invoice_url: string;
}

export async function createNowPaymentsInvoice(
  input: CreateInvoiceInput,
): Promise<CreateInvoiceResponse> {
  const apiKey = process.env.NOWPAYMENTS_API_KEY || "";
  if (!apiKey) {
    throw new Error("NOWPAYMENTS_API_KEY غير مُعد في متغيرات البيئة.");
  }

  const baseUrl = getBaseUrl();
  const res = await fetch(`${baseUrl}/invoice`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({
      price_amount: input.priceAmount,
      price_currency: "usd",
      order_id: input.orderId,
      order_description: input.orderDescription,
      ipn_callback_url: input.ipnCallbackUrl,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error(`[NOWPayments] Invoice creation failed (${res.status}):`, errText);
    throw new Error(`فشل إنشاء فاتورة الدفع (${res.status}).`);
  }

  const data = (await res.json()) as CreateInvoiceResponse;
  if (!data?.invoice_url) {
    throw new Error("استجابة NOWPayments لا تحتوي على رابط الفاتورة (invoice_url).");
  }
  return data;
}
