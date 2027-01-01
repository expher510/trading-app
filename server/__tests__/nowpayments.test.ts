import { describe, expect, it } from "vitest";
import {
  canonicalSortJson,
  computeIpnSignature,
  getBaseUrl,
  verifyIpnSignature,
} from "../services/nowpayments.js";

describe("NOWPayments Integration", () => {
  const secret = "test-ipn-secret-key";

  it("switches base URL between sandbox and production", () => {
    expect(getBaseUrl("sandbox")).toBe("https://api-sandbox.nowpayments.io/v1");
    expect(getBaseUrl("production")).toBe("https://api.nowpayments.io/v1");
  });

  it("sorts nested object keys alphabetically deterministically", () => {
    const a = { z: 1, a: { d: 4, b: 2 }, m: [3, { y: 1, x: 2 }] };
    const b = { m: [3, { x: 2, y: 1 }], a: { b: 2, d: 4 }, z: 1 };
    expect(canonicalSortJson(a)).toBe(canonicalSortJson(b));
  });

  it("verifies valid HMAC-SHA512 IPN signature regardless of key order", () => {
    const payloadOrdered = {
      order_id: "tt_u1_pro-5k_12345",
      pay_amount: 49,
      pay_currency: "usdttrc20",
      payment_id: 987654,
      payment_status: "finished",
    };
    const payloadShuffled = {
      payment_status: "finished",
      order_id: "tt_u1_pro-5k_12345",
      payment_id: 987654,
      pay_currency: "usdttrc20",
      pay_amount: 49,
    };

    const sig = computeIpnSignature(payloadOrdered, secret);
    expect(verifyIpnSignature(payloadShuffled, sig, secret)).toBe(true);
  });

  it("rejects tampered payload or wrong secret", () => {
    const payload = { order_id: "tt_1", payment_status: "finished", price_amount: 49 };
    const sig = computeIpnSignature(payload, secret);

    expect(verifyIpnSignature({ ...payload, price_amount: 10 }, sig, secret)).toBe(false);
    expect(verifyIpnSignature(payload, sig, "wrong-secret")).toBe(false);
    expect(verifyIpnSignature(payload, "invalid-sig", secret)).toBe(false);
    expect(verifyIpnSignature(payload, undefined, secret)).toBe(false);
  });
});
