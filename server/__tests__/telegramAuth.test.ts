import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyTelegramInitData } from "../middleware/auth.js";

function buildSignedInitData(
  botToken: string,
  user: { id: number; first_name: string; username?: string; photo_url?: string },
  authDateSec: number,
): string {
  const params = new URLSearchParams();
  params.set("auth_date", String(authDateSec));
  params.set("query_id", "AAHdF6IQAAAAAN0XohDhrOrc");
  params.set("user", JSON.stringify(user));

  const pairs = Array.from(params.entries())
    .map(([k, v]) => `${k}=${v}`)
    .sort((a, b) => a.localeCompare(b));
  const dataCheckString = pairs.join("\n");

  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  params.set("hash", hash);
  return params.toString();
}

describe("Telegram initData HMAC-SHA256 verification", () => {
  const botToken = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11";
  const user = {
    id: 987654321,
    first_name: "أحمد",
    username: "ahmed_trader",
    photo_url: "https://example.com/avatar.jpg",
  };

  it("accepts a valid freshly signed initData payload", () => {
    const now = Math.floor(Date.now() / 1000);
    const initData = buildSignedInitData(botToken, user, now);
    const result = verifyTelegramInitData(initData, botToken);
    expect(result).toEqual(user);
  });

  it("rejects tampered user data", () => {
    const now = Math.floor(Date.now() / 1000);
    const initData = buildSignedInitData(botToken, user, now);
    const tampered = initData.replace("987654321", "111111111");
    expect(verifyTelegramInitData(tampered, botToken)).toBeNull();
  });

  it("rejects expired auth_date", () => {
    const old = Math.floor(Date.now() / 1000) - 100_000;
    const initData = buildSignedInitData(botToken, user, old);
    expect(verifyTelegramInitData(initData, botToken, 86400)).toBeNull();
  });

  it("rejects wrong bot token", () => {
    const now = Math.floor(Date.now() / 1000);
    const initData = buildSignedInitData(botToken, user, now);
    expect(verifyTelegramInitData(initData, "wrong-token")).toBeNull();
  });
});
