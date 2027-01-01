import { pool } from "../db/pool.js";
import { priceFeed, type MarketTick } from "../services/priceFeed.js";
import {
  calculatePnl,
  closeAllPositions,
  closePosition,
  evaluateAccountRules,
  fillPendingOrder,
  round2,
} from "../services/tradingEngine.js";
import { broadcastToUser } from "../ws/hub.js";

let isRunning = false;
let listener: ((ticks: Record<string, MarketTick>) => void) | null = null;
let lastDailyResetCheck = 0;

async function runDailyResetIfNeeded(): Promise<void> {
  const now = Date.now();
  if (now - lastDailyResetCheck < 30_000) return;
  lastDailyResetCheck = now;

  await pool.query(`
    UPDATE challenge_accounts
    SET daily_start_equity = equity,
        daily_reset_at = NOW(),
        updated_at = NOW()
    WHERE status = 'ACTIVE'
      AND (daily_reset_at AT TIME ZONE 'UTC')::date < (NOW() AT TIME ZONE 'UTC')::date
  `);
}

async function processPendingOrders(ticks: Record<string, MarketTick>): Promise<void> {
  const symbols = Object.keys(ticks);
  if (symbols.length === 0) return;

  const pendingRes = await pool.query(
    `SELECT p.id, p.user_id, p.symbol, p.side, p.order_type, p.requested_price, p.stop_price
     FROM positions p
     JOIN challenge_accounts ca ON ca.id = p.account_id
     WHERE p.status = 'PENDING' AND ca.status = 'ACTIVE' AND p.symbol = ANY($1::text[])`,
    [symbols],
  );

  for (const row of pendingRes.rows) {
    const tick = ticks[row.symbol];
    if (!tick) continue;

    const reqPrice = row.requested_price != null ? Number(row.requested_price) : null;
    const stopPrice = row.stop_price != null ? Number(row.stop_price) : null;
    let triggered = false;
    let fillPrice = 0;

    if (row.order_type === "LIMIT" && reqPrice != null) {
      if (row.side === "BUY" && tick.ask <= reqPrice) {
        triggered = true;
        fillPrice = tick.ask;
      } else if (row.side === "SELL" && tick.bid >= reqPrice) {
        triggered = true;
        fillPrice = tick.bid;
      }
    } else if (row.order_type === "STOP" && stopPrice != null) {
      if (row.side === "BUY" && tick.ask >= stopPrice) {
        triggered = true;
        fillPrice = tick.ask;
      } else if (row.side === "SELL" && tick.bid <= stopPrice) {
        triggered = true;
        fillPrice = tick.bid;
      }
    }

    if (triggered) {
      await fillPendingOrder(row.user_id, row.id, fillPrice).catch((err) => {
        console.warn("[RiskEngine] Pending order fill failed:", err?.message || err);
      });
    }
  }
}

async function processOpenPositionsAndRules(ticks: Record<string, MarketTick>): Promise<void> {
  const accRes = await pool.query(`
    SELECT ca.*, ct.daily_dd_pct, ct.max_dd_pct, ct.profit_target_pct
    FROM challenge_accounts ca
    JOIN challenge_tiers ct ON ct.id = ca.tier_id
    WHERE ca.status = 'ACTIVE'
  `);
  if (accRes.rowCount === 0) return;

  const posRes = await pool.query(`
    SELECT * FROM positions
    WHERE status = 'OPEN' AND account_id = ANY($1::uuid[])
  `, [accRes.rows.map((a) => a.id)]);

  const posByAccount = new Map<string, any[]>();
  for (const p of posRes.rows) {
    const arr = posByAccount.get(p.account_id) ?? [];
    arr.push(p);
    posByAccount.set(p.account_id, arr);
  }

  for (const account of accRes.rows) {
    const positions = posByAccount.get(account.id) ?? [];
    if (positions.length === 0) continue;

    let floatingSum = 0;
    let marginSum = 0;
    let closedAny = false;

    for (const pos of positions) {
      const tick = ticks[pos.symbol] ?? priceFeed.getTick(pos.symbol);
      if (!tick) {
        floatingSum += Number(pos.unrealized_pnl || 0);
        marginSum += Number(pos.margin || 0);
        continue;
      }

      const markPrice = pos.side === "BUY" ? tick.bid : tick.ask;
      const sl = pos.stop_loss != null ? Number(pos.stop_loss) : null;
      const tp = pos.take_profit != null ? Number(pos.take_profit) : null;

      // Auto-trigger SL / TP on the server
      const hitSl =
        sl != null && (pos.side === "BUY" ? markPrice <= sl : markPrice >= sl);
      const hitTp =
        tp != null && (pos.side === "BUY" ? markPrice >= tp : markPrice <= tp);

      if (hitSl || hitTp) {
        closedAny = true;
        await closePosition(account.user_id, pos.id, undefined, hitTp ? "TP" : "SL").catch(
          (err) => console.warn("[RiskEngine] SL/TP close failed:", err?.message || err),
        );
        continue;
      }

      const unrealized = calculatePnl(
        pos.side,
        Number(pos.entry_price),
        markPrice,
        Number(pos.quantity),
        Number(pos.contract_size),
      );
      floatingSum += unrealized;
      marginSum += Number(pos.margin || 0);

      if (Math.abs(unrealized - Number(pos.unrealized_pnl || 0)) >= 0.01) {
        await pool.query(
          `UPDATE positions SET unrealized_pnl = $1, updated_at = NOW() WHERE id = $2`,
          [unrealized, pos.id],
        );
        broadcastToUser(account.user_id, "positions", {
          eventType: "PositionUpdated",
          accountId: account.id,
          positionId: pos.id,
          unrealizedPnl: unrealized,
          quantity: Number(pos.quantity),
          averagePrice: Number(pos.entry_price),
        });
      }
    }

    // Re-read balance if an SL/TP close mutated DB inside this cycle
    let currentBalance = Number(account.balance);
    let currentQualifying = Number(account.qualifying_profit || 0);
    if (closedAny) {
      const fresh = await pool.query(
        `SELECT status, balance, qualifying_profit FROM challenge_accounts WHERE id = $1`,
        [account.id],
      );
      if (!fresh.rows[0] || fresh.rows[0].status !== "ACTIVE") continue;
      currentBalance = Number(fresh.rows[0].balance);
      currentQualifying = Number(fresh.rows[0].qualifying_profit || 0);
    }

    const equity = round2(currentBalance + floatingSum);
    const freeMargin = round2(equity - marginSum);
    const hwm = Math.max(Number(account.high_water_mark), equity);

    const ruleStatus = evaluateAccountRules({
      startingBalance: Number(account.starting_balance),
      dailyStartEquity: Number(account.daily_start_equity),
      equity,
      qualifyingProfit: currentQualifying,
      dailyDdPct: Number(account.daily_dd_pct),
      maxDdPct: Number(account.max_dd_pct),
      profitTargetPct: Number(account.profit_target_pct),
    });

    if (ruleStatus === "FAILED_DAILY_DD" || ruleStatus === "FAILED_MAX_DD") {
      const reason = ruleStatus === "FAILED_DAILY_DD" ? "Daily Drawdown" : "Max Drawdown";
      const closeReason = ruleStatus === "FAILED_DAILY_DD" ? "DAILY_DD" : "MAX_DD";
      await closeAllPositions(account.user_id, account.id, closeReason);
      await pool.query(
        `UPDATE positions SET status = 'CANCELED', updated_at = NOW()
         WHERE account_id = $1 AND status = 'PENDING'`,
        [account.id],
      );
      await pool.query(
        `UPDATE challenge_accounts
         SET status = 'FAILED', fail_reason = $1, failed_at = NOW(), updated_at = NOW()
         WHERE id = $2`,
        [reason, account.id],
      );
      broadcastToUser(account.user_id, "account", {
        eventType: "ChallengeStatusChanged",
        accountId: account.id,
        status: "FAILED",
        failReason: reason,
        message:
          reason === "Daily Drawdown"
            ? "تم إغلاق الحساب تلقائياً لتجاوز حد الخسارة اليومي (3%)."
            : "تم إغلاق الحساب تلقائياً لتجاوز أقصى خسارة مسموحة (5%).",
      });
      continue;
    }

    if (ruleStatus === "PASSED") {
      await pool.query(
        `UPDATE challenge_accounts
         SET equity = $1, free_margin = $2, high_water_mark = $3,
             status = 'PASSED', passed_at = NOW(), updated_at = NOW()
         WHERE id = $4`,
        [equity, freeMargin, hwm, account.id],
      );
      broadcastToUser(account.user_id, "account", {
        eventType: "ChallengeStatusChanged",
        accountId: account.id,
        status: "PASSED",
        message: "مبروك! لقد حققت هدف الربح (10%) واجتزت تحدي TeleTrade بنجاح.",
      });
      continue;
    }

    await pool.query(
      `UPDATE challenge_accounts
       SET equity = $1, margin_used = $2, free_margin = $3, high_water_mark = $4, updated_at = NOW()
       WHERE id = $5`,
      [equity, round2(marginSum), freeMargin, hwm, account.id],
    );

    broadcastToUser(account.user_id, "account", {
      eventType: "EquityUpdated",
      accountId: account.id,
      balance: currentBalance,
      equity,
      marginUsed: round2(marginSum),
      freeMargin,
    });
  }
}

export async function evaluateRiskTick(ticks: Record<string, MarketTick>): Promise<void> {
  if (isRunning) return;
  isRunning = true;
  try {
    await runDailyResetIfNeeded();
    await processPendingOrders(ticks);
    await processOpenPositionsAndRules(ticks);
  } catch (err: any) {
    console.error("[RiskEngine] Tick evaluation error:", err?.message || err);
  } finally {
    isRunning = false;
  }
}

export function startRiskEngine(): void {
  if (listener) return;
  listener = (ticks) => {
    evaluateRiskTick(ticks).catch(() => {});
  };
  priceFeed.on("ticks", listener);
  console.log("[RiskEngine] Background risk engine worker active.");
}

export function stopRiskEngine(): void {
  if (listener) {
    priceFeed.off("ticks", listener);
    listener = null;
  }
}
