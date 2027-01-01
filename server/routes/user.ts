import { Router } from "express";
import bcrypt from "bcryptjs";
import { pool, withTransaction } from "../db/pool.js";
import {
  requireAuth,
  sanitizeUser,
  signJwt,
  upsertTelegramUser,
  verifyTelegramInitData,
} from "../middleware/auth.js";

export const userRouter = Router();

/**
 * POST /api/user/telegram-auth
 * Strictly verifies Telegram initData HMAC-SHA256 before issuing a session token.
 */
userRouter.post("/telegram-auth", async (req, res) => {
  try {
    const { initData } = req.body ?? {};
    const botToken = process.env.TELEGRAM_BOT_TOKEN || "";

    if (!botToken) {
      return res.status(503).json({
        status: "error",
        message: "لم يتم إعداد TELEGRAM_BOT_TOKEN على الخادم بعد.",
      });
    }

    if (typeof initData !== "string" || !initData.trim()) {
      return res.status(401).json({
        status: "error",
        message: "بيانات مصادقة Telegram (initData) مطلوبة.",
      });
    }

    const tgUser = verifyTelegramInitData(initData, botToken);
    if (!tgUser) {
      return res.status(401).json({
        status: "error",
        message: "فشل التحقق من توقيع Telegram initData.",
      });
    }

    const user = await upsertTelegramUser(tgUser);
    const token = signJwt(user.id);
    return res.json({ status: "success", token, user });
  } catch (err: any) {
    console.error("[user/telegram-auth]", err);
    return res.status(500).json({ status: "error", message: "خطأ داخلي أثناء المصادقة." });
  }
});

/**
 * POST /api/user/register
 * Desktop web fallback registration with bcryptjs password hashing.
 */
userRouter.post("/register", async (req, res) => {
  try {
    const { email, password, firstName } = req.body ?? {};
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        status: "error",
        message: "يرجى إدخال بريد إلكتروني صالح.",
      });
    }
    if (typeof password !== "string" || password.length < 6) {
      return res.status(400).json({
        status: "error",
        message: "يجب أن لا تقل كلمة المرور عن 6 أحرف.",
      });
    }

    const exists = await pool.query("SELECT id FROM users WHERE LOWER(email) = $1", [cleanEmail]);
    if (exists.rowCount && exists.rowCount > 0) {
      return res.status(409).json({
        status: "error",
        message: "هذا البريد الإلكتروني مسجل مسبقاً.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const name = typeof firstName === "string" && firstName.trim() ? firstName.trim() : "متداول";

    const inserted = await pool.query(
      `INSERT INTO users (email, password_hash, first_name)
       VALUES ($1, $2, $3)
       RETURNING id, telegram_id, email, first_name, username, photo_url, created_at`,
      [cleanEmail, passwordHash, name],
    );

    const user = sanitizeUser(inserted.rows[0]);
    const token = signJwt(user.id);
    return res.status(201).json({ status: "success", token, user });
  } catch (err: any) {
    console.error("[user/register]", err);
    return res.status(500).json({ status: "error", message: "تعذر إنشاء الحساب." });
  }
});

/**
 * POST /api/user/login
 * Desktop web fallback login with bcryptjs verification + signed JWT.
 */
userRouter.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!cleanEmail || typeof password !== "string" || !password) {
      return res.status(400).json({
        status: "error",
        message: "يرجى إدخال البريد الإلكتروني وكلمة المرور.",
      });
    }

    const result = await pool.query(
      "SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1",
      [cleanEmail],
    );
    const row = result.rows[0];
    if (!row || !row.password_hash) {
      return res.status(401).json({
        status: "error",
        message: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
      });
    }

    const valid = await bcrypt.compare(password, row.password_hash);
    if (!valid) {
      return res.status(401).json({
        status: "error",
        message: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
      });
    }

    const user = sanitizeUser(row);
    const token = signJwt(user.id);
    return res.json({ status: "success", token, user });
  } catch (err: any) {
    console.error("[user/login]", err);
    return res.status(500).json({ status: "error", message: "تعذر تسجيل الدخول." });
  }
});

/**
 * GET /api/user/me
 * Returns authenticated user profile and challenge accounts.
 */
userRouter.get("/me", requireAuth, async (req, res) => {
  try {
    const accountsRes = await pool.query(
      `SELECT ca.*, ct.name_ar AS tier_name_ar, ct.name_en AS tier_name_en,
              ct.daily_dd_pct, ct.max_dd_pct, ct.profit_target_pct, ct.profit_split_pct
       FROM challenge_accounts ca
       JOIN challenge_tiers ct ON ct.id = ca.tier_id
       WHERE ca.user_id = $1
       ORDER BY CASE WHEN ca.status = 'ACTIVE' THEN 0 WHEN ca.status = 'PASSED' THEN 1 ELSE 2 END, ca.created_at DESC`,
      [req.authUser!.id],
    );

    return res.json({
      status: "success",
      user: req.authUser,
      accounts: accountsRes.rows,
    });
  } catch (err: any) {
    console.error("[user/me]", err);
    return res.status(500).json({ status: "error", message: "تعذر تحميل بيانات الحساب." });
  }
});

/**
 * POST /api/user/generate-link-code
 * Generates a 6-digit code inside Telegram Mini App to link with Web.
 */
userRouter.post("/generate-link-code", requireAuth, async (req, res) => {
  try {
    const user = req.authUser!;
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await pool.query("UPDATE link_codes SET used = TRUE WHERE user_id = $1 AND used = FALSE", [
      user.id,
    ]);
    await pool.query(
      `INSERT INTO link_codes (code, user_id, telegram_id, expires_at, used)
       VALUES ($1, $2, $3, $4, FALSE)`,
      [code, user.id, user.telegram_id, expiresAt],
    );

    return res.json({
      status: "success",
      code,
      expires_at: expiresAt.toISOString(),
      message: "تم إنشاء كود الربط بنجاح (صالح لمدة 15 دقيقة).",
    });
  } catch (err: any) {
    console.error("[user/generate-link-code]", err);
    return res.status(500).json({ status: "error", message: "تعذر إنشاء كود الربط." });
  }
});

/**
 * POST /api/user/redeem-link-code
 * Redeems a 6-digit code on Web to sign in as that Telegram user.
 */
userRouter.post("/redeem-link-code", async (req, res) => {
  try {
    const rawCode = typeof req.body?.code === "string" ? req.body.code : "";
    const cleanCode = rawCode.trim().replace(/[\s-]/g, "");
    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({
        status: "error",
        message: "يرجى إدخال كود الربط المكون من 6 أرقام.",
      });
    }

    const user = await withTransaction(async (client) => {
      const linkRes = await client.query(
        `SELECT * FROM link_codes
         WHERE code = $1 AND used = FALSE AND expires_at > NOW()
         FOR UPDATE`,
        [cleanCode],
      );
      const linkRow = linkRes.rows[0];
      if (!linkRow) {
        return null;
      }

      await client.query("UPDATE link_codes SET used = TRUE WHERE id = $1", [linkRow.id]);

      const userRes = await client.query(
        `SELECT id, telegram_id, email, first_name, username, photo_url, created_at
         FROM users WHERE id = $1`,
        [linkRow.user_id],
      );
      return userRes.rows[0] ? sanitizeUser(userRes.rows[0]) : null;
    });

    if (!user) {
      return res.status(400).json({
        status: "error",
        message: "كود الربط غير صحيح أو انتهت صلاحيته.",
      });
    }

    const token = signJwt(user.id);
    return res.json({
      status: "success",
      message: "تم ربط الحساب بنجاح! مرحباً بك في TeleTrade.",
      token,
      user,
    });
  } catch (err: any) {
    console.error("[user/redeem-link-code]", err);
    return res.status(500).json({ status: "error", message: "تعذر تفعيل كود الربط." });
  }
});
