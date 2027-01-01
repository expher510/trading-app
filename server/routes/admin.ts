import { Router, type Request, type Response, type NextFunction } from "express";
import crypto from "node:crypto";
import { pool, withTransaction } from "../db/pool.js";

export const adminRouter = Router();

function getAdminPassword(): string {
  return process.env.ADMIN_PASSWORD || "";
}

function getAdminSecretKey(): string {
  return process.env.ADMIN_SECRET_KEY || process.env.JWT_SECRET || "teletrade-admin-dev-secret";
}

const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();

function generateAdminToken(): string {
  const secret = getAdminSecretKey();
  const timestamp = Date.now();
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}:${secret}`)
    .digest("hex");
  return Buffer.from(`${timestamp}:${signature}`).toString("base64");
}

function verifyAdminToken(token: string): boolean {
  try {
    const secret = getAdminSecretKey();
    const decoded = Buffer.from(token, "base64").toString("utf8");
    const [timestampStr, signature] = decoded.split(":");
    const timestamp = parseInt(timestampStr || "", 10);
    if (!timestamp || !signature || isNaN(timestamp)) return false;
    if (Date.now() - timestamp > 12 * 60 * 60 * 1000) return false;

    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(`${timestamp}:${secret}`)
      .digest("hex");
    const a = Buffer.from(signature, "hex");
    const b = Buffer.from(expectedSig, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.headers["x-admin-token"];
  if (typeof token !== "string" || !verifyAdminToken(token)) {
    return res.status(401).json({
      error: "غير مصرح بالدخول. جلسة الإدارة منتهية أو غير صحيحة.",
    });
  }
  next();
}

adminRouter.post("/login", (req: Request, res: Response) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();

  const attempt = loginAttempts.get(ip) || { count: 0, lockedUntil: 0 };
  if (attempt.lockedUntil > now) {
    const waitMins = Math.ceil((attempt.lockedUntil - now) / 60000);
    return res.status(429).json({
      error: `تم حظر محاولات الدخول مؤقتاً. يرجى المحاولة بعد ${waitMins} دقيقة.`,
    });
  }

  const expected = getAdminPassword();
  if (!expected) {
    return res.status(503).json({ error: "لم يتم إعداد ADMIN_PASSWORD على الخادم." });
  }

  const { password } = req.body ?? {};
  if (typeof password !== "string" || !password) {
    return res.status(400).json({ error: "كلمة المرور مطلوبة." });
  }

  if (password !== expected) {
    attempt.count += 1;
    if (attempt.count >= 5) {
      attempt.lockedUntil = now + 15 * 60 * 1000;
    }
    loginAttempts.set(ip, attempt);
    return res.status(401).json({
      error: "كلمة مرور الإدارة غير صحيحة.",
      remainingAttempts: Math.max(0, 5 - attempt.count),
    });
  }

  loginAttempts.delete(ip);
  return res.json({
    success: true,
    token: generateAdminToken(),
    message: "تم تسجيل الدخول كمسؤول TeleTrade بنجاح.",
  });
});

adminRouter.get("/stats", requireAdminAuth, async (_req: Request, res: Response) => {
  try {
    const [users, accounts, payouts, payments] = await Promise.all([
      pool.query("SELECT COUNT(*)::int AS count FROM users"),
      pool.query("SELECT COUNT(*)::int AS count, COALESCE(SUM(equity),0) AS total_equity FROM challenge_accounts WHERE status = 'ACTIVE'"),
      pool.query("SELECT COUNT(*)::int AS count, COALESCE(SUM(amount),0) AS sum FROM payout_requests WHERE status = 'PENDING'"),
      pool.query("SELECT COUNT(*)::int AS count, COALESCE(SUM(price_amount),0) AS sum FROM payments WHERE status = 'completed'"),
    ]);

    res.json({
      userCount: users.rows[0].count,
      totalUserBalance: Number(accounts.rows[0].total_equity),
      activeChallengeCount: accounts.rows[0].count,
      pendingRefundCount: payouts.rows[0].count,
      pendingRefundSum: Number(payouts.rows[0].sum),
      totalDepositCount: payments.rows[0].count,
      totalDepositSum: Number(payments.rows[0].sum),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

adminRouter.get("/withdrawals", requireAdminAuth, async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT pr.*, u.email, u.first_name, u.telegram_id, ca.balance AS current_user_balance, ca.status AS account_status
      FROM payout_requests pr
      LEFT JOIN users u ON u.id = pr.user_id
      LEFT JOIN challenge_accounts ca ON ca.id = pr.account_id
      ORDER BY CASE WHEN pr.status = 'PENDING' THEN 0 ELSE 1 END, pr.created_at DESC
    `);
    res.json(
      result.rows.map((r) => ({
        ...r,
        amount: Number(r.amount),
        current_user_balance: Number(r.current_user_balance || 0),
        reason: r.admin_note,
      })),
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

adminRouter.post("/withdrawals/:id/approve", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "تم اعتماد التحويل";
    const result = await withTransaction(async (client) => {
      const upd = await client.query(
        `UPDATE payout_requests
         SET status = 'APPROVED', admin_note = $1, processed_at = NOW()
         WHERE id = $2 AND status = 'PENDING'
         RETURNING *`,
        [note, id],
      );
      if (!upd.rowCount) {
        throw new Error("طلب السحب غير موجود أو تمت معالجته مسبقاً.");
      }
      await client.query(
        `INSERT INTO admin_logs (action, target_user_id, details)
         VALUES ('APPROVE_PAYOUT', $1, $2)`,
        [upd.rows[0].user_id, `اعتماد سحب أرباح $${upd.rows[0].amount} للمحفظة ${upd.rows[0].wallet_address}`],
      );
      return upd.rows[0];
    });
    res.json({ success: true, payout: result });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

adminRouter.post("/withdrawals/:id/reject", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if (!reason) return res.status(400).json({ error: "يرجى كتابة سبب الرفض." });

    const result = await withTransaction(async (client) => {
      const upd = await client.query(
        `UPDATE payout_requests
         SET status = 'REJECTED', admin_note = $1, processed_at = NOW()
         WHERE id = $2 AND status = 'PENDING'
         RETURNING *`,
        [reason, id],
      );
      if (!upd.rowCount) {
        throw new Error("طلب السحب غير موجود أو تمت معالجته مسبقاً.");
      }
      await client.query(
        `INSERT INTO admin_logs (action, target_user_id, details)
         VALUES ('REJECT_PAYOUT', $1, $2)`,
        [upd.rows[0].user_id, `رفض سحب أرباح $${upd.rows[0].amount}. السبب: ${reason}`],
      );
      return upd.rows[0];
    });
    res.json({ success: true, payout: result });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

adminRouter.get("/users", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const params: any[] = [];
    let where = "";
    if (search) {
      params.push(`%${search}%`);
      where = `WHERE LOWER(COALESCE(u.email,'')) LIKE $1
                 OR LOWER(COALESCE(u.first_name,'')) LIKE $1
                 OR CAST(COALESCE(u.telegram_id, 0) AS TEXT) LIKE $1`;
    }
    const result = await pool.query(
      `SELECT u.id, u.email, u.first_name, u.telegram_id, u.created_at,
              COALESCE((SELECT equity FROM challenge_accounts ca WHERE ca.user_id = u.id ORDER BY ca.created_at DESC LIMIT 1), 0) AS balance,
              (SELECT COUNT(*)::int FROM payments p WHERE p.user_id = u.id AND p.status = 'completed') AS deposit_count,
              COALESCE((SELECT SUM(price_amount) FROM payments p WHERE p.user_id = u.id AND p.status = 'completed'), 0) AS total_deposited
       FROM users u
       ${where}
       ORDER BY u.created_at DESC
       LIMIT 200`,
      params,
    );
    res.json(
      result.rows.map((r) => ({
        ...r,
        balance: Number(r.balance),
        total_deposited: Number(r.total_deposited),
      })),
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

adminRouter.get("/logs", requireAdminAuth, async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT l.*, u.email, u.first_name, u.telegram_id
      FROM admin_logs l
      LEFT JOIN users u ON u.id = l.target_user_id
      ORDER BY l.created_at DESC
      LIMIT 100
    `);
    res.json(result.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
