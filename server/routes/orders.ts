import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.js";
import {
  TradingError,
  cancelPendingOrder,
  closeAllPositions,
  closePosition,
  formatAccountRow,
  formatOrderRow,
  formatPositionRow,
  modifyPosition,
  openOrder,
} from "../services/tradingEngine.js";

export const ordersRouter = Router();
export const accountsRouter = Router();

ordersRouter.use(requireAuth);
accountsRouter.use(requireAuth);

// ── POST /api/orders/open ──
ordersRouter.post("/open", async (req, res) => {
  try {
    const order = await openOrder(req.authUser!.id, {
      accountId: req.body?.accountId,
      symbol: req.body?.symbol,
      side: req.body?.side,
      type: req.body?.type || "MARKET",
      quantity: Number(req.body?.quantity),
      price: req.body?.price != null ? Number(req.body.price) : undefined,
      stopPrice: req.body?.stopPrice != null ? Number(req.body.stopPrice) : undefined,
      stopLoss: req.body?.stopLoss != null ? Number(req.body.stopLoss) : undefined,
      takeProfit: req.body?.takeProfit != null ? Number(req.body.takeProfit) : undefined,
    });
    return res.status(201).json({ status: "success", order, data: order });
  } catch (err: any) {
    const status = err instanceof TradingError ? err.status : 400;
    const code = err instanceof TradingError ? err.code : "ORDER_ERROR";
    return res.status(status).json({
      status: "error",
      error: { code, message: err?.message || "تعذر تنفيذ الأمر." },
      message: err?.message || "تعذر تنفيذ الأمر.",
    });
  }
});

// ── POST /api/orders/close ──
ordersRouter.post("/close", async (req, res) => {
  try {
    const positionId = req.body?.positionId || req.body?.id;
    if (!positionId || typeof positionId !== "string") {
      return res.status(400).json({ status: "error", message: "معرف الصفقة مطلوب." });
    }
    const quantity = req.body?.quantity != null ? Number(req.body.quantity) : undefined;
    const result = await closePosition(req.authUser!.id, positionId, quantity, "MANUAL");
    return res.json({ status: "success", ...result });
  } catch (err: any) {
    const status = err instanceof TradingError ? err.status : 400;
    return res.status(status).json({
      status: "error",
      message: err?.message || "تعذر إغلاق الصفقة.",
    });
  }
});

// ── POST /api/orders/close-all ──
ordersRouter.post("/close-all", async (req, res) => {
  try {
    const accountId = req.body?.accountId;
    if (!accountId || typeof accountId !== "string") {
      return res.status(400).json({ status: "error", message: "معرف الحساب مطلوب." });
    }
    const result = await closeAllPositions(req.authUser!.id, accountId, "MANUAL");
    return res.json({ status: "success", ...result });
  } catch (err: any) {
    const status = err instanceof TradingError ? err.status : 400;
    return res.status(status).json({ status: "error", message: err?.message || "تعذر إغلاق الصفقات." });
  }
});

// ── PATCH /api/orders/position/:id ──
ordersRouter.patch("/position/:id", async (req, res) => {
  try {
    const position = await modifyPosition(req.authUser!.id, String(req.params.id), {
      stopLoss: req.body?.stopLoss,
      takeProfit: req.body?.takeProfit,
    });
    return res.json({ status: "success", position, data: position });
  } catch (err: any) {
    const status = err instanceof TradingError ? err.status : 400;
    return res.status(status).json({ status: "error", message: err?.message || "تعذر تعديل الصفقة." });
  }
});

// ── DELETE /api/orders/:id ──
ordersRouter.delete("/:id", async (req, res) => {
  try {
    const result = await cancelPendingOrder(req.authUser!.id, String(req.params.id));
    return res.json({ status: "success", ...result });
  } catch (err: any) {
    const status = err instanceof TradingError ? err.status : 400;
    return res.status(status).json({ status: "error", message: err?.message || "تعذر إلغاء الأمر." });
  }
});

// ── GET /api/orders ──
ordersRouter.get("/", async (req, res) => {
  try {
    const accountId = typeof req.query.accountId === "string" ? req.query.accountId : null;
    const rows = accountId
      ? await pool.query(
          `SELECT * FROM positions
           WHERE user_id = $1 AND account_id = $2
           ORDER BY created_at DESC LIMIT 200`,
          [req.authUser!.id, accountId],
        )
      : await pool.query(
          `SELECT * FROM positions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200`,
          [req.authUser!.id],
        );
    res.json(rows.rows.map(formatOrderRow));
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// ── GET /api/orders/positions ──
ordersRouter.get("/positions", async (req, res) => {
  try {
    const accountId = typeof req.query.accountId === "string" ? req.query.accountId : null;
    const rows = accountId
      ? await pool.query(
          `SELECT * FROM positions
           WHERE user_id = $1 AND account_id = $2 AND status = 'OPEN'
           ORDER BY opened_at DESC`,
          [req.authUser!.id, accountId],
        )
      : await pool.query(
          `SELECT * FROM positions
           WHERE user_id = $1 AND status = 'OPEN'
           ORDER BY opened_at DESC`,
          [req.authUser!.id],
        );
    res.json(rows.rows.map(formatPositionRow));
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// ── GET /api/orders/history ──
ordersRouter.get("/history", async (req, res) => {
  try {
    const accountId = typeof req.query.accountId === "string" ? req.query.accountId : null;
    const rows = accountId
      ? await pool.query(
          `SELECT * FROM trades_history
           WHERE user_id = $1 AND account_id = $2
           ORDER BY closed_at DESC LIMIT 200`,
          [req.authUser!.id, accountId],
        )
      : await pool.query(
          `SELECT * FROM trades_history
           WHERE user_id = $1
           ORDER BY closed_at DESC LIMIT 200`,
          [req.authUser!.id],
        );

    const data = rows.rows.map((r) => ({
      id: r.id,
      accountId: r.account_id,
      symbolName: r.symbol,
      side: r.side === "BUY" ? "LONG" : "SHORT",
      quantity: Number(r.quantity),
      entryPrice: Number(r.entry_price),
      exitPrice: Number(r.exit_price),
      realizedPnl: Number(r.gross_pnl),
      netPnl: Number(r.net_pnl),
      commission: Number(r.commission),
      swap: 0,
      holdSeconds: Number(r.hold_seconds),
      qualifiesForTarget: Boolean(r.qualifies_for_target),
      cappedTargetProfit: Number(r.capped_target_profit),
      closeReason: r.close_reason,
      openedAt: r.opened_at instanceof Date ? r.opened_at.toISOString() : r.opened_at,
      closedAt: r.closed_at instanceof Date ? r.closed_at.toISOString() : r.closed_at,
      isPartialClose: false,
    }));

    res.json({
      data,
      total: data.length,
      page: 1,
      pageSize: 200,
      totalPages: 1,
    });
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// ── GET /api/accounts ──
accountsRouter.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ca.*, ct.name_ar AS tier_name_ar, ct.name_en AS tier_name_en,
              ct.daily_dd_pct, ct.max_dd_pct, ct.profit_target_pct, ct.profit_split_pct
       FROM challenge_accounts ca
       JOIN challenge_tiers ct ON ct.id = ca.tier_id
       WHERE ca.user_id = $1
       ORDER BY CASE WHEN ca.status = 'ACTIVE' THEN 0 WHEN ca.status = 'PASSED' THEN 1 ELSE 2 END, ca.created_at DESC`,
      [req.authUser!.id],
    );
    res.json(result.rows.map(formatAccountRow));
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});

// ── GET /api/accounts/:id/metrics ──
accountsRouter.get("/:id/metrics", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ca.*, ct.name_ar AS tier_name_ar, ct.name_en AS tier_name_en,
              ct.daily_dd_pct, ct.max_dd_pct, ct.profit_target_pct, ct.profit_split_pct
       FROM challenge_accounts ca
       JOIN challenge_tiers ct ON ct.id = ca.tier_id
       WHERE ca.id = $1 AND ca.user_id = $2`,
      [String(req.params.id), req.authUser!.id],
    );
    const row = result.rows[0];
    if (!row) {
      return res.status(404).json({ status: "error", message: "الحساب غير موجود." });
    }
    const formatted = formatAccountRow(row);
    res.json({
      accountId: formatted.id,
      equity: formatted.equity,
      balance: formatted.balance,
      freeMargin: formatted.freeMargin,
      marginUsed: formatted.marginUsed,
      floatingPnl: formatted.floatingPnl,
      dailyPnl: formatted.dailyPnl,
      ddDaily: formatted.ddDaily,
      ddDailyMax: formatted.ddDailyMax,
      ddTotal: formatted.ddTotal,
      ddTotalMax: formatted.ddTotalMax,
      ddTrailing: null,
      ddTrailingMax: null,
      trailingDrawdownFloor: null,
      trailingDrawdownPeak: null,
      trailingDrawdownMode: null,
      trailingDrawdownTrailMode: null,
      trailingDrawdownFloorLocked: false,
      trailingDrawdownTrailToBreakeven: false,
      profitTargetPercent: formatted.profitTargetPercent,
      profitTargetAmount: formatted.profitTargetAmount,
      profitTargetProgress: formatted.profitTargetProgress,
      qualifyingProfit: formatted.qualifyingProfit,
      minTradingDays: null,
      tradingDaysCompleted: 0,
      minDaysProgress: 0,
      status: formatted.status,
      failReason: formatted.failReason,
      phase: formatted.phase,
      highWaterMark: formatted.highWaterMark,
      startingBalance: formatted.startingBalance,
      withdrawableProfit: formatted.withdrawableProfit,
      profitSplitPct: formatted.profitSplitPct,
      currency: "USD",
      lastMarkTs: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ status: "error", message: err?.message });
  }
});
