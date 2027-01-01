import { Router } from "express";
import { pool, withTransaction } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.js";

export const payoutsRouter = Router();
payoutsRouter.use(requireAuth);

// ── GET /api/payouts ──
payoutsRouter.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT pr.*, ca.starting_balance, ca.status AS account_status, ct.name_ar AS tier_name_ar
       FROM payout_requests pr
       JOIN challenge_accounts ca ON ca.id = pr.account_id
       JOIN challenge_tiers ct ON ct.id = ca.tier_id
       WHERE pr.user_id = $1
       ORDER BY pr.created_at DESC`,
      [req.authUser!.id],
    );

    res.json({
      status: "success",
      payouts: result.rows.map((r) => ({
        id: r.id,
        accountId: r.account_id,
        tierNameAr: r.tier_name_ar,
        startingBalance: Number(r.starting_balance),
        amount: Number(r.amount),
        walletAddress: r.wallet_address,
        network: r.network,
        status: r.status,
        adminNote: r.admin_note,
        createdAt: r.created_at,
        processedAt: r.processed_at,
      })),
    });
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// ── POST /api/payouts/request (Strictly unlocked ONLY when account.status === 'PASSED') ──
payoutsRouter.post("/request", async (req, res) => {
  try {
    const { accountId, walletAddress, network } = req.body ?? {};
    const cleanWallet = typeof walletAddress === "string" ? walletAddress.trim() : "";
    const cleanNetwork =
      typeof network === "string" && ["TRC20", "BEP20", "TON", "ERC20"].includes(network.toUpperCase())
        ? network.toUpperCase()
        : "TRC20";

    if (!accountId || typeof accountId !== "string") {
      return res.status(400).json({ status: "error", message: "يرجى تحديد حساب التحدي." });
    }
    if (cleanWallet.length < 10) {
      return res.status(400).json({ status: "error", message: "يرجى إدخال عنوان محفظة USDT صالح." });
    }

    const result = await withTransaction(async (client) => {
      const accRes = await client.query(
        `SELECT ca.*, ct.profit_split_pct
         FROM challenge_accounts ca
         JOIN challenge_tiers ct ON ct.id = ca.tier_id
         WHERE ca.id = $1 AND ca.user_id = $2
         FOR UPDATE`,
        [accountId, req.authUser!.id],
      );
      const account = accRes.rows[0];
      if (!account) {
        return { errorStatus: 404, error: "حساب التحدي غير موجود." };
      }

      if (account.status !== "PASSED") {
        return {
          errorStatus: 403,
          error: "سحب الأرباح متاح فقط للحسابات التي اجتازت التحدي بنجاح (PASSED).",
        };
      }

      const existingRes = await client.query(
        `SELECT id FROM payout_requests
         WHERE account_id = $1 AND status IN ('PENDING', 'APPROVED', 'PAID')
         LIMIT 1`,
        [accountId],
      );
      if (existingRes.rowCount && existingRes.rowCount > 0) {
        return {
          errorStatus: 409,
          error: "تم تقديم طلب سحب أرباح لهذا الحساب مسبقاً وهو قيد المعالجة أو مكتمل.",
        };
      }

      const profit = Number(account.balance) - Number(account.starting_balance);
      const splitPct = Number(account.profit_split_pct || 80);
      const eligibleAmount = Math.round(Math.max(0, profit * (splitPct / 100)) * 100) / 100;
      if (eligibleAmount <= 0) {
        return { errorStatus: 400, error: "لا توجد أرباح قابلة للسحب في هذا الحساب." };
      }

      const insertRes = await client.query(
        `INSERT INTO payout_requests (user_id, account_id, amount, wallet_address, network, status)
         VALUES ($1, $2, $3, $4, $5, 'PENDING')
         RETURNING *`,
        [req.authUser!.id, accountId, eligibleAmount, cleanWallet, cleanNetwork],
      );

      await client.query(
        `INSERT INTO admin_logs (action, target_user_id, details)
         VALUES ('REQUEST_PAYOUT', $1, $2)`,
        [
          req.authUser!.id,
          `طلب سحب أرباح تحدي بقيمة $${eligibleAmount} (${cleanNetwork}) إلى المحفظة ${cleanWallet}`,
        ],
      );

      return { payout: insertRes.rows[0] };
    });

    if ("error" in result) {
      return res.status(result.errorStatus!).json({ status: "error", message: result.error });
    }

    return res.status(201).json({
      status: "success",
      message: "تم إرسال طلب سحب الأرباح بنجاح وسيتم مراجعته من فريق TeleTrade.",
      payout: {
        id: result.payout.id,
        accountId: result.payout.account_id,
        amount: Number(result.payout.amount),
        walletAddress: result.payout.wallet_address,
        network: result.payout.network,
        status: result.payout.status,
        createdAt: result.payout.created_at,
      },
    });
  } catch (err: any) {
    console.error("[payouts/request]", err);
    return res.status(500).json({ status: "error", message: "تعذر إرسال طلب سحب الأرباح." });
  }
});
