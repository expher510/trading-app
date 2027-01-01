import { Router } from "express";
import { pool, withTransaction } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.js";
import {
  createNowPaymentsInvoice,
  getNowPaymentsEnv,
  verifyIpnSignature,
} from "../services/nowpayments.js";
import { formatAccountRow } from "../services/tradingEngine.js";
import { broadcastToUser } from "../ws/hub.js";

export const paymentsRouter = Router();

const ALLOWED_PAYMENT_STATUSES = new Set([
  "pending",
  "waiting",
  "confirming",
  "confirmed",
  "finished",
  "completed",
  "failed",
  "expired",
  "refunded",
]);

function getAppBaseUrl(): string {
  return (process.env.APP_BASE_URL || "http://localhost:3001").replace(/\/$/, "");
}

// ── GET /api/payments/tiers ──
paymentsRouter.get("/tiers", async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, slug, name_ar, name_en, description_ar,
              account_size, price_usd, daily_dd_pct, max_dd_pct,
              profit_target_pct, profit_split_pct, max_leverage, sort_order
       FROM challenge_tiers
       WHERE is_active = TRUE
       ORDER BY sort_order ASC, price_usd ASC`,
    );

    const tiers = result.rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      nameAr: r.name_ar,
      nameEn: r.name_en,
      descriptionAr: r.description_ar,
      accountSize: Number(r.account_size),
      priceUsd: Number(r.price_usd),
      dailyDdPct: Number(r.daily_dd_pct),
      maxDdPct: Number(r.max_dd_pct),
      profitTargetPct: Number(r.profit_target_pct),
      profitSplitPct: Number(r.profit_split_pct),
      maxLeverage: Number(r.max_leverage),
      sortOrder: Number(r.sort_order),
    }));

    res.json({ status: "success", env: getNowPaymentsEnv(), tiers });
  } catch (err: any) {
    console.error("[payments/tiers]", err);
    res.status(500).json({ status: "error", message: "تعذر تحميل باقات التحدي." });
  }
});

// ── GET /api/payments/my ──
paymentsRouter.get("/my", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.id, p.order_id, p.price_amount, p.price_currency, p.pay_currency,
              p.status, p.invoice_url, p.created_at, p.updated_at,
              ct.name_ar AS tier_name_ar, ct.account_size
       FROM payments p
       JOIN challenge_tiers ct ON ct.id = p.tier_id
       WHERE p.user_id = $1
       ORDER BY p.created_at DESC
       LIMIT 50`,
      [req.authUser!.id],
    );
    res.json({
      status: "success",
      payments: result.rows.map((r) => ({
        id: r.id,
        orderId: r.order_id,
        priceAmount: Number(r.price_amount),
        priceCurrency: r.price_currency,
        payCurrency: r.pay_currency,
        status: r.status,
        invoiceUrl: r.invoice_url,
        tierNameAr: r.tier_name_ar,
        accountSize: Number(r.account_size),
        createdAt: r.created_at,
      })),
    });
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// ── POST /api/payments/create-invoice ──
paymentsRouter.post("/create-invoice", requireAuth, async (req, res) => {
  try {
    const tierId = typeof req.body?.tierId === "string" ? req.body.tierId.trim() : "";
    if (!tierId) {
      return res.status(400).json({ status: "error", message: "يرجى اختيار باقة التحدي." });
    }

    const tierRes = await pool.query(
      `SELECT * FROM challenge_tiers WHERE (id::text = $1 OR slug = $1) AND is_active = TRUE LIMIT 1`,
      [tierId],
    );
    const tier = tierRes.rows[0];
    if (!tier) {
      return res.status(404).json({ status: "error", message: "باقة التحدي غير موجودة." });
    }

    const userId = req.authUser!.id;
    const orderId = `tt_${userId}_${tier.slug}_${Date.now()}`;
    const priceAmount = Number(tier.price_usd);
    const appBaseUrl = getAppBaseUrl();

    const insertRes = await pool.query(
      `INSERT INTO payments (user_id, tier_id, order_id, price_amount, price_currency, status)
       VALUES ($1, $2, $3, $4, 'usd', 'pending')
       RETURNING id`,
      [userId, tier.id, orderId, priceAmount],
    );
    const paymentId = insertRes.rows[0].id;

    try {
      const invoice = await createNowPaymentsInvoice({
        priceAmount,
        orderId,
        orderDescription: `TeleTrade Challenge — ${tier.name_en} ($${Number(tier.account_size).toLocaleString("en-US")})`,
        ipnCallbackUrl: `${appBaseUrl}/api/payments/webhook`,
        successUrl: `${appBaseUrl}/?payment=success&order=${encodeURIComponent(orderId)}`,
        cancelUrl: `${appBaseUrl}/?payment=cancelled&order=${encodeURIComponent(orderId)}`,
      });

      await pool.query(
        `UPDATE payments
         SET nowpayments_invoice_id = $1, invoice_url = $2, updated_at = NOW()
         WHERE id = $3`,
        [String(invoice.id), invoice.invoice_url, paymentId],
      );

      return res.status(201).json({
        status: "success",
        paymentId,
        orderId,
        invoice_url: invoice.invoice_url,
        env: getNowPaymentsEnv(),
      });
    } catch (invoiceErr: any) {
      await pool.query(
        `UPDATE payments SET status = 'failed', updated_at = NOW() WHERE id = $1`,
        [paymentId],
      );
      return res.status(502).json({
        status: "error",
        message: invoiceErr?.message || "تعذر إنشاء فاتورة الدفع لدى NOWPayments.",
      });
    }
  } catch (err: any) {
    console.error("[payments/create-invoice]", err);
    return res.status(500).json({ status: "error", message: "خطأ داخلي أثناء إنشاء الفاتورة." });
  }
});

// ── POST /api/payments/webhook (NOWPayments IPN Callback) ──
paymentsRouter.post("/webhook", async (req, res) => {
  try {
    const ipnSecret = process.env.NOWPAYMENTS_IPN_SECRET || "";
    const sigHeader = req.headers["x-nowpayments-sig"];
    const sig = typeof sigHeader === "string" ? sigHeader : undefined;

    if (!verifyIpnSignature(req.body, sig, ipnSecret)) {
      console.warn("[NOWPayments Webhook] Rejected invalid x-nowpayments-sig signature.");
      return res.status(401).json({ error: "Invalid signature" });
    }

    const payload = req.body as Record<string, any>;
    const orderId = typeof payload?.order_id === "string" ? payload.order_id : "";
    const paymentStatus = String(payload?.payment_status || "").toLowerCase();
    const npPaymentId = payload?.payment_id != null ? String(payload.payment_id) : null;
    const payCurrency = typeof payload?.pay_currency === "string" ? payload.pay_currency : null;
    const payAmount = payload?.pay_amount != null ? Number(payload.pay_amount) : null;

    if (!orderId) {
      return res.status(400).json({ error: "Missing order_id" });
    }

    const txResult = await withTransaction(async (client) => {
      const payRes = await client.query(
        `SELECT * FROM payments WHERE order_id = $1 FOR UPDATE`,
        [orderId],
      );
      const payment = payRes.rows[0];
      if (!payment) {
        return { kind: "not_found" as const };
      }

      // Idempotency guard: already completed
      if (payment.status === "completed") {
        return { kind: "already_completed" as const, paymentId: payment.id };
      }

      const isConfirmed = paymentStatus === "finished" || paymentStatus === "confirmed";
      if (!isConfirmed) {
        const nextStatus = ALLOWED_PAYMENT_STATUSES.has(paymentStatus) ? paymentStatus : "pending";
        await client.query(
          `UPDATE payments
           SET status = $1,
               nowpayments_payment_id = COALESCE($2, nowpayments_payment_id),
               pay_currency = COALESCE($3, pay_currency),
               pay_amount = COALESCE($4, pay_amount),
               raw_webhook_payload = $5::jsonb,
               updated_at = NOW()
           WHERE id = $6`,
          [
            nextStatus,
            npPaymentId,
            payCurrency,
            Number.isFinite(payAmount) ? payAmount : null,
            JSON.stringify(payload),
            payment.id,
          ],
        );
        return { kind: "updated" as const, status: nextStatus };
      }

      // Single DB transaction: mark payment completed & activate challenge_account
      await client.query(
        `UPDATE payments
         SET status = 'completed',
             nowpayments_payment_id = COALESCE($1, nowpayments_payment_id),
             pay_currency = COALESCE($2, pay_currency),
             pay_amount = COALESCE($3, pay_amount),
             raw_webhook_payload = $4::jsonb,
             updated_at = NOW()
         WHERE id = $5`,
        [
          npPaymentId,
          payCurrency,
          Number.isFinite(payAmount) ? payAmount : null,
          JSON.stringify(payload),
          payment.id,
        ],
      );

      const tierRes = await client.query(
        `SELECT * FROM challenge_tiers WHERE id = $1`,
        [payment.tier_id],
      );
      const tier = tierRes.rows[0];
      const accountSize = Number(tier.account_size);
      const leverage = Number(tier.max_leverage || 100);

      const accRes = await client.query(
        `INSERT INTO challenge_accounts (
           user_id, tier_id, payment_id, status,
           starting_balance, balance, equity,
           daily_start_equity, daily_reset_at, high_water_mark,
           qualifying_profit, margin_used, free_margin, leverage
         )
         VALUES ($1,$2,$3,'ACTIVE',$4,$4,$4,$4,NOW(),$4,0,0,$4,$5)
         ON CONFLICT (payment_id) DO NOTHING
         RETURNING *`,
        [payment.user_id, payment.tier_id, payment.id, accountSize, leverage],
      );

      const accountRow = accRes.rows[0];
      return {
        kind: "activated" as const,
        userId: payment.user_id as string,
        account: accountRow
          ? formatAccountRow({
              ...accountRow,
              tier_name_ar: tier.name_ar,
              tier_name_en: tier.name_en,
              daily_dd_pct: tier.daily_dd_pct,
              max_dd_pct: tier.max_dd_pct,
              profit_target_pct: tier.profit_target_pct,
              profit_split_pct: tier.profit_split_pct,
            })
          : null,
      };
    });

    if (txResult.kind === "not_found") {
      return res.status(404).json({ error: "Payment order not found" });
    }

    if (txResult.kind === "activated" && txResult.account) {
      broadcastToUser(txResult.userId, "account", {
        eventType: "ChallengeActivated",
        accountId: txResult.account.id,
        account: txResult.account,
        message: "تم تأكيد الدفع وتفعيل حساب التحدي الخاص بك بنجاح!",
      });
      return res.json({ ok: true, status: "activated", accountId: txResult.account.id });
    }

    return res.json({ ok: true, status: txResult.kind });
  } catch (err: any) {
    console.error("[NOWPayments Webhook] Error:", err);
    return res.status(500).json({ error: "Webhook processing failed" });
  }
});
