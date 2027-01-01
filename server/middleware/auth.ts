import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { pool } from "../db/pool.js";

export interface TelegramWebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

export interface AuthUser {
  id: string;
  telegram_id: number | null;
  email: string | null;
  first_name: string | null;
  username: string | null;
  photo_url: string | null;
  created_at?: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

let warnedMissingJwt = false;
function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.trim().length >= 16) return secret.trim();
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET environment variable must be set (min 16 chars) in production.");
  }
  if (!warnedMissingJwt) {
    warnedMissingJwt = true;
    console.warn("[Auth] JWT_SECRET not set; using insecure development fallback secret.");
  }
  return "teletrade-dev-only-jwt-secret-change-in-production";
}

export function signJwt(userId: string): string {
  return jwt.sign({ sub: userId }, getJwtSecret(), { expiresIn: "30d" });
}

export function verifyJwt(token: string): { sub: string } | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (decoded && typeof decoded === "object" && typeof (decoded as any).sub === "string") {
      return { sub: (decoded as any).sub };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Verifies official Telegram WebApp initData HMAC-SHA256 signature.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyTelegramInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = 86400,
): TelegramWebAppUser | null {
  if (!initData || !botToken) return null;

  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash || !/^[0-9a-fA-F]{64}$/.test(hash)) return null;

    const pairs: string[] = [];
    for (const [key, value] of params.entries()) {
      if (key === "hash") continue;
      pairs.push(`${key}=${value}`);
    }
    pairs.sort((a, b) => a.localeCompare(b));
    const dataCheckString = pairs.join("\n");

    const secretKey = crypto
      .createHmac("sha256", "WebAppData")
      .update(botToken)
      .digest();

    const expectedHex = crypto
      .createHmac("sha256", secretKey)
      .update(dataCheckString)
      .digest("hex");

    const sigBuf = Buffer.from(hash.toLowerCase(), "hex");
    const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const authDateStr = params.get("auth_date");
    if (authDateStr) {
      const authDate = Number(authDateStr);
      const nowSec = Math.floor(Date.now() / 1000);
      if (!Number.isFinite(authDate) || authDate <= 0) return null;
      if (nowSec - authDate > maxAgeSeconds) return null;
      if (authDate - nowSec > 300) return null;
    }

    const userRaw = params.get("user");
    if (!userRaw) return null;
    const parsed = JSON.parse(userRaw) as TelegramWebAppUser;
    if (!parsed || typeof parsed.id !== "number") return null;

    return {
      id: parsed.id,
      first_name: parsed.first_name,
      last_name: parsed.last_name,
      username: parsed.username,
      photo_url: parsed.photo_url,
    };
  } catch {
    return null;
  }
}

export function sanitizeUser(row: any): AuthUser {
  return {
    id: row.id,
    telegram_id: row.telegram_id != null ? Number(row.telegram_id) : null,
    email: row.email ?? null,
    first_name: row.first_name ?? null,
    username: row.username ?? null,
    photo_url: row.photo_url ?? null,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

export async function upsertTelegramUser(tgUser: TelegramWebAppUser): Promise<AuthUser> {
  const fullName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ").trim() || "متداول";
  const res = await pool.query(
    `INSERT INTO users (telegram_id, first_name, username, photo_url)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (telegram_id) DO UPDATE SET
       first_name = COALESCE(EXCLUDED.first_name, users.first_name),
       username = COALESCE(EXCLUDED.username, users.username),
       photo_url = COALESCE(EXCLUDED.photo_url, users.photo_url),
       updated_at = NOW()
     RETURNING id, telegram_id, email, first_name, username, photo_url, created_at`,
    [tgUser.id, fullName, tgUser.username || null, tgUser.photo_url || null],
  );
  return sanitizeUser(res.rows[0]);
}

export async function getUserById(userId: string): Promise<AuthUser | null> {
  const res = await pool.query(
    `SELECT id, telegram_id, email, first_name, username, photo_url, created_at
     FROM users WHERE id = $1`,
    [userId],
  );
  return res.rows[0] ? sanitizeUser(res.rows[0]) : null;
}

export async function resolveAuthFromCredentials(opts: {
  initData?: string;
  bearerToken?: string;
}): Promise<AuthUser | null> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN || "";

  if (opts.initData && botToken) {
    const tgUser = verifyTelegramInitData(opts.initData, botToken);
    if (tgUser) {
      return upsertTelegramUser(tgUser);
    }
  }

  if (opts.bearerToken) {
    const payload = verifyJwt(opts.bearerToken);
    if (payload?.sub) {
      return getUserById(payload.sub);
    }
  }

  return null;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const initDataHeader = req.headers["x-telegram-init-data"];
    const initData = typeof initDataHeader === "string" ? initDataHeader.trim() : undefined;

    const authHeader = req.headers.authorization;
    const bearerToken =
      typeof authHeader === "string" && authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : undefined;

    const user = await resolveAuthFromCredentials({ initData, bearerToken });
    if (!user) {
      return res.status(401).json({
        status: "error",
        error: "UNAUTHORIZED",
        message: "غير مصرح. يرجى تسجيل الدخول أو فتح التطبيق من داخل Telegram.",
      });
    }

    req.authUser = user;
    next();
  } catch (err: any) {
    console.error("[Auth Middleware] Error:", err.message);
    return res.status(401).json({
      status: "error",
      error: "UNAUTHORIZED",
      message: "فشل التحقق من الجلسة.",
    });
  }
}
