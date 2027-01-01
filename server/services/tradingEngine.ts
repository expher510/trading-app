import { pool, withTransaction } from "../db/pool.js";
import { withUserLock } from "./lock.js";
import { isTickFresh, MAX_TICK_AGE_MS, priceFeed, type SymbolSpec } from "./priceFeed.js";
import { broadcastToUser } from "../ws/hub.js";

export const MIN_HOLD_SECONDS = 30;
export const CONSISTENCY_MAX_RATIO = 0.4;

export type TradeSide = "BUY" | "SELL";
export type OrderType = "MARKET" | "LIMIT" | "STOP";
export type CloseReason = "MANUAL" | "SL" | "TP" | "DAILY_DD" | "MAX_DD";
export type AccountRuleStatus = "ACTIVE" | "PASSED" | "FAILED_DAILY_DD" | "FAILED_MAX_DD";

export class TradingError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "TRADING_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ── Pure Calculation & Anti-Cheat Helpers (Unit-Testable) ──

export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function calculateMargin(
  price: number,
  quantity: number,
  contractSize: number,
  leverage: number,
): number {
  const safeLev = leverage > 0 ? leverage : 100;
  return round2((price * quantity * contractSize) / safeLev);
}

export function calculateCommission(spec: Pick<SymbolSpec, "commission">, quantity: number): number {
  const perLot = Number(spec.commission || 0);
  return round2(Math.max(0, perLot * quantity));
}

export function calculatePnl(
  side: TradeSide,
  entryPrice: number,
  exitPrice: number,
  quantity: number,
  contractSize: number,
): number {
  const dir = side === "BUY" ? 1 : -1;
  return round2((exitPrice - entryPrice) * quantity * contractSize * dir);
}

export interface AntiCheatInput {
  grossPnl: number;
  holdSeconds: number;
  startingBalance: number;
  profitTargetPct: number;
}

export interface AntiCheatResult {
  qualifiesForTarget: boolean;
  cappedTargetProfit: number;
  maxPerTradeProfit: number;
  wasCapped: boolean;
  holdTooShort: boolean;
}

/**
 * TeleTrade Anti-Cheat Evaluation:
 * 1) Minimum trade hold time: 30 seconds (shorter winning trades do not count toward Profit Target).
 * 2) Consistency rule: No single trade can contribute more than 40% of the required Profit Target.
 * Losses always count fully toward drawdown/target equity.
 */
export function evaluateTradeAntiCheat(input: AntiCheatInput): AntiCheatResult {
  const targetProfit = input.startingBalance * (input.profitTargetPct / 100);
  const maxPerTradeProfit = round2(targetProfit * CONSISTENCY_MAX_RATIO);
  const holdTooShort = input.holdSeconds < MIN_HOLD_SECONDS;

  if (holdTooShort) {
    return {
      qualifiesForTarget: false,
      cappedTargetProfit: input.grossPnl < 0 ? round2(input.grossPnl) : 0,
      maxPerTradeProfit,
      wasCapped: false,
      holdTooShort: true,
    };
  }

  if (input.grossPnl > 0 && input.grossPnl > maxPerTradeProfit) {
    return {
      qualifiesForTarget: true,
      cappedTargetProfit: maxPerTradeProfit,
      maxPerTradeProfit,
      wasCapped: true,
      holdTooShort: false,
    };
  }

  return {
    qualifiesForTarget: true,
    cappedTargetProfit: round2(input.grossPnl),
    maxPerTradeProfit,
    wasCapped: false,
    holdTooShort: false,
  };
}

export interface AccountRuleInput {
  startingBalance: number;
  dailyStartEquity: number;
  equity: number;
  qualifyingProfit: number;
  dailyDdPct: number;
  maxDdPct: number;
  profitTargetPct: number;
}

export function evaluateAccountRules(input: AccountRuleInput): AccountRuleStatus {
  const {
    startingBalance,
    dailyStartEquity,
    equity,
    qualifyingProfit,
    dailyDdPct,
    maxDdPct,
    profitTargetPct,
  } = input;

  if (dailyStartEquity > 0) {
    const dailyLossPct = ((dailyStartEquity - equity) / dailyStartEquity) * 100;
    if (dailyLossPct >= dailyDdPct) {
      return "FAILED_DAILY_DD";
    }
  }

  if (startingBalance > 0) {
    const totalLossPct = ((startingBalance - equity) / startingBalance) * 100;
    if (totalLossPct >= maxDdPct) {
      return "FAILED_MAX_DD";
    }

    const targetProfit = startingBalance * (profitTargetPct / 100);
    const targetEquity = startingBalance + targetProfit;
    if (equity >= targetEquity - 0.001 && qualifyingProfit >= targetProfit - 0.001) {
      return "PASSED";
    }
  }

  return "ACTIVE";
}

// ── Serializers (Matches Frontend Schema Shapes) ──

export function formatAccountRow(row: any) {
  const startingBalance = Number(row.starting_balance);
  const balance = Number(row.balance);
  const equity = Number(row.equity);
  const dailyStartEquity = Number(row.daily_start_equity);
  const marginUsed = Number(row.margin_used);
  const freeMargin = Number(row.free_margin);
  const qualifyingProfit = Number(row.qualifying_profit || 0);
  const dailyDdPct = Number(row.daily_dd_pct ?? 3);
  const maxDdPct = Number(row.max_dd_pct ?? 5);
  const profitTargetPct = Number(row.profit_target_pct ?? 10);
  const profitSplitPct = Number(row.profit_split_pct ?? 80);

  const dailyLossPct =
    dailyStartEquity > 0 ? Math.max(0, ((dailyStartEquity - equity) / dailyStartEquity) * 100) : 0;
  const maxLossPct =
    startingBalance > 0 ? Math.max(0, ((startingBalance - equity) / startingBalance) * 100) : 0;
  const targetAmount = startingBalance * (profitTargetPct / 100);
  const profitTargetProgress =
    targetAmount > 0 ? Math.min(100, Math.max(0, (qualifyingProfit / targetAmount) * 100)) : 0;
  const rawProfit = balance - startingBalance;

  return {
    id: row.id,
    userId: row.user_id,
    tierId: row.tier_id,
    templateId: row.tier_id,
    label: row.tier_name_ar || row.tier_name_en || `تحدي $${startingBalance.toLocaleString("en-US")}`,
    status: row.status as "ACTIVE" | "PASSED" | "FAILED",
    failReason: row.fail_reason ?? null,
    startingBalance,
    balance,
    equity,
    dailyStartEquity,
    highWaterMark: Number(row.high_water_mark || startingBalance),
    qualifyingProfit,
    margin: marginUsed,
    marginUsed,
    freeMargin,
    floatingPnl: round2(equity - balance),
    dailyPnl: round2(equity - dailyStartEquity),
    leverage: Number(row.leverage || 100),
    ddDaily: round2(dailyLossPct),
    ddDailyMax: dailyDdPct,
    ddTotal: round2(maxLossPct),
    ddTotalMax: maxDdPct,
    profitTargetPercent: profitTargetPct,
    profitTargetAmount: round2(targetAmount),
    profitTargetProgress: round2(profitTargetProgress),
    profitSplitPct,
    withdrawableProfit:
      row.status === "PASSED" ? round2(Math.max(0, rawProfit * (profitSplitPct / 100))) : 0,
    phase: row.status === "PASSED" ? "FUNDED" : "CHALLENGE",
    passedAt: row.passed_at ?? null,
    failedAt: row.failed_at ?? null,
    startDate: row.created_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isHftMode: false,
    template: {
      name: row.tier_name_ar || row.tier_name_en || "TeleTrade Challenge",
      startingBalance,
      instrumentType: "FOREX",
    },
  };
}

export function formatPositionRow(row: any) {
  return {
    id: row.id,
    accountId: row.account_id,
    symbolName: row.symbol,
    side: row.side === "BUY" ? "LONG" : "SHORT",
    rawSide: row.side as TradeSide,
    orderType: row.order_type as OrderType,
    status: row.status,
    quantity: Number(row.quantity),
    contractSize: Number(row.contract_size),
    entryPrice: Number(row.entry_price ?? row.requested_price ?? row.stop_price ?? 0),
    currentPrice: Number(row.entry_price ?? row.requested_price ?? row.stop_price ?? 0),
    unrealizedPnl: Number(row.unrealized_pnl || 0),
    margin: Number(row.margin || 0),
    commission: Number(row.commission || 0),
    takeProfit: row.take_profit != null ? Number(row.take_profit) : null,
    stopLoss: row.stop_loss != null ? Number(row.stop_loss) : null,
    openedAt: row.opened_at instanceof Date ? row.opened_at.toISOString() : row.opened_at ?? row.created_at,
  };
}

export function formatOrderRow(row: any) {
  const mappedStatus =
    row.status === "PENDING"
      ? "OPEN"
      : row.status === "OPEN" || row.status === "CLOSED"
        ? "FILLED"
        : "CANCELED";
  return {
    id: row.id,
    accountId: row.account_id,
    symbolName: row.symbol,
    side: row.side as TradeSide,
    type: row.order_type as OrderType,
    quantity: Number(row.quantity),
    price: row.requested_price != null ? Number(row.requested_price) : null,
    stopPrice: row.stop_price != null ? Number(row.stop_price) : null,
    takeProfit: row.take_profit != null ? Number(row.take_profit) : null,
    stopLoss: row.stop_loss != null ? Number(row.stop_loss) : null,
    status: mappedStatus,
    filledQuantity: row.status === "PENDING" || row.status === "CANCELED" ? 0 : Number(row.quantity),
    avgFillPrice: row.entry_price != null ? Number(row.entry_price) : null,
    comment: null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

function validateSlTp(side: TradeSide, entryPrice: number, sl?: number | null, tp?: number | null): void {
  if (sl != null) {
    if (!Number.isFinite(sl) || sl <= 0) {
      throw new TradingError("قيمة وقف الخسارة (SL) غير صالحة.", 400, "INVALID_SL");
    }
    if (side === "BUY" && sl >= entryPrice) {
      throw new TradingError("يجب أن يكون وقف الخسارة أقل من سعر الدخول لصفقة الشراء.", 400, "INVALID_SL");
    }
    if (side === "SELL" && sl <= entryPrice) {
      throw new TradingError("يجب أن يكون وقف الخسارة أعلى من سعر الدخول لصفقة البيع.", 400, "INVALID_SL");
    }
  }
  if (tp != null) {
    if (!Number.isFinite(tp) || tp <= 0) {
      throw new TradingError("قيمة جني الأرباح (TP) غير صالحة.", 400, "INVALID_TP");
    }
    if (side === "BUY" && tp <= entryPrice) {
      throw new TradingError("يجب أن يكون جني الأرباح أعلى من سعر الدخول لصفقة الشراء.", 400, "INVALID_TP");
    }
    if (side === "SELL" && tp >= entryPrice) {
      throw new TradingError("يجب أن يكون جني الأرباح أقل من سعر الدخول لصفقة البيع.", 400, "INVALID_TP");
    }
  }
}

export interface OpenOrderInput {
  accountId?: string;
  symbol: string;
  side: TradeSide;
  type: OrderType;
  quantity: number;
  price?: number;
  stopPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
}

export async function openOrder(userId: string, input: OpenOrderInput) {
  const symbol = String(input.symbol || "").toUpperCase();
  const spec = priceFeed.getSymbolSpec(symbol);
  if (!spec || !spec.isActive) {
    throw new TradingError("الرمز المحدد غير مدعوم.", 400, "INVALID_SYMBOL");
  }

  const side = input.side;
  if (side !== "BUY" && side !== "SELL") {
    throw new TradingError("نوع الصفقة غير صالح (BUY / SELL).", 400, "INVALID_SIDE");
  }

  const orderType = input.type || "MARKET";
  if (orderType !== "MARKET" && orderType !== "LIMIT" && orderType !== "STOP") {
    throw new TradingError("نوع الأمر غير صالح (MARKET / LIMIT / STOP).", 400, "INVALID_ORDER_TYPE");
  }

  const quantity = Number(input.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000) {
    throw new TradingError("حجم اللوت يجب أن يكون بين 0.01 و 1000.", 400, "INVALID_QUANTITY");
  }

  return withUserLock(userId, async () => {
    const liveTick = priceFeed.getTick(symbol);
    if (!isTickFresh(liveTick, MAX_TICK_AGE_MS)) {
      throw new TradingError(
        "توقفت تغذية الأسعار الحية مؤقتاً. تم تعليق التنفيذ لحماية الحساب.",
        503,
        "STALE_PRICE",
      );
    }
    const tick = liveTick!;

    const result = await withTransaction(async (client) => {
      const accountQuery = input.accountId
        ? await client.query(
            `SELECT ca.*, ct.daily_dd_pct, ct.max_dd_pct, ct.profit_target_pct, ct.profit_split_pct,
                    ct.name_ar AS tier_name_ar, ct.name_en AS tier_name_en
             FROM challenge_accounts ca
             JOIN challenge_tiers ct ON ct.id = ca.tier_id
             WHERE ca.id = $1 AND ca.user_id = $2
             FOR UPDATE`,
            [input.accountId, userId],
          )
        : await client.query(
            `SELECT ca.*, ct.daily_dd_pct, ct.max_dd_pct, ct.profit_target_pct, ct.profit_split_pct,
                    ct.name_ar AS tier_name_ar, ct.name_en AS tier_name_en
             FROM challenge_accounts ca
             JOIN challenge_tiers ct ON ct.id = ca.tier_id
             WHERE ca.user_id = $1 AND ca.status = 'ACTIVE'
             ORDER BY ca.created_at DESC
             LIMIT 1
             FOR UPDATE`,
            [userId],
          );

      const account = accountQuery.rows[0];
      if (!account) {
        throw new TradingError("لا يوجد حساب تحدي نشط. اشترك في إحدى الباقات للبدء.", 403, "NO_ACTIVE_ACCOUNT");
      }
      if (account.status === "PASSED") {
        throw new TradingError("مبروك! لقد اجتزت هذا التحدي بالفعل. يمكنك الآن طلب سحب الأرباح.", 403, "ACCOUNT_PASSED");
      }
      if (account.status === "FAILED") {
        throw new TradingError(`تم إغلاق هذا الحساب (${account.fail_reason || "مخالفة قواعد التحدي"}).`, 403, "ACCOUNT_FAILED");
      }

      const leverage = Math.min(Number(account.leverage || 100), spec.maxLeverage);
      const commission = calculateCommission(spec, quantity);

      if (orderType === "MARKET") {
        // Server-authoritative fill: Buy at Ask, Sell at Bid
        const entryPrice = side === "BUY" ? tick.ask : tick.bid;
        validateSlTp(side, entryPrice, input.stopLoss ?? null, input.takeProfit ?? null);

        const margin = calculateMargin(entryPrice, quantity, spec.contractSize, leverage);
        const freeMargin = Number(account.free_margin);
        if (margin + commission > freeMargin) {
          throw new TradingError(
            `الهامش المتاح غير كافٍ. المطلوب: $${round2(margin + commission)}، المتاح: $${round2(freeMargin)}`,
            400,
            "INSUFFICIENT_MARGIN",
          );
        }

        const newBalance = round2(Number(account.balance) - commission);
        const newMarginUsed = round2(Number(account.margin_used) + margin);
        const newEquity = round2(Number(account.equity) - commission);
        const newFreeMargin = round2(newEquity - newMarginUsed);

        const posRes = await client.query(
          `INSERT INTO positions (
             account_id, user_id, symbol, side, order_type, status,
             quantity, contract_size, entry_price, stop_loss, take_profit,
             commission, margin, unrealized_pnl, opened_at
           )
           VALUES ($1,$2,$3,$4,'MARKET','OPEN',$5,$6,$7,$8,$9,$10,$11,0,NOW())
           RETURNING *`,
          [
            account.id,
            userId,
            symbol,
            side,
            quantity,
            spec.contractSize,
            entryPrice,
            input.stopLoss ?? null,
            input.takeProfit ?? null,
            commission,
            margin,
          ],
        );

        const updatedAccRes = await client.query(
          `UPDATE challenge_accounts
           SET balance = $1, equity = $2, margin_used = $3, free_margin = $4, updated_at = NOW()
           WHERE id = $5
           RETURNING *`,
          [newBalance, newEquity, newMarginUsed, newFreeMargin, account.id],
        );

        return {
          kind: "MARKET" as const,
          position: formatPositionRow(posRes.rows[0]),
          order: formatOrderRow(posRes.rows[0]),
          account: {
            ...account,
            ...updatedAccRes.rows[0],
          },
        };
      }

      // Pending LIMIT or STOP order
      const reqPrice = orderType === "LIMIT" ? Number(input.price) : null;
      const stopPrice = orderType === "STOP" ? Number(input.stopPrice) : null;
      const triggerPrice = orderType === "LIMIT" ? reqPrice! : stopPrice!;

      if (!Number.isFinite(triggerPrice) || triggerPrice <= 0) {
        throw new TradingError("يرجى إدخال سعر تنفيذ صالح للأمر المعلق.", 400, "INVALID_PRICE");
      }
      validateSlTp(side, triggerPrice, input.stopLoss ?? null, input.takeProfit ?? null);

      const estMargin = calculateMargin(triggerPrice, quantity, spec.contractSize, leverage);
      if (estMargin + commission > Number(account.free_margin)) {
        throw new TradingError("الهامش المتاح غير كافٍ لتعليق هذا الأمر.", 400, "INSUFFICIENT_MARGIN");
      }

      const posRes = await client.query(
        `INSERT INTO positions (
           account_id, user_id, symbol, side, order_type, status,
           quantity, contract_size, requested_price, stop_price, stop_loss, take_profit,
           commission, margin, unrealized_pnl
         )
         VALUES ($1,$2,$3,$4,$5,'PENDING',$6,$7,$8,$9,$10,$11,$12,$13,0)
         RETURNING *`,
        [
          account.id,
          userId,
          symbol,
          side,
          orderType,
          quantity,
          spec.contractSize,
          reqPrice,
          stopPrice,
          input.stopLoss ?? null,
          input.takeProfit ?? null,
          commission,
          estMargin,
        ],
      );

      return {
        kind: "PENDING" as const,
        order: formatOrderRow(posRes.rows[0]),
        account,
      };
    });

    if (result.kind === "MARKET") {
      broadcastToUser(userId, "orders", {
        eventType: "OrderFilled",
        accountId: result.account.id,
        orderId: result.order.id,
        _entity: result.order,
      });
      broadcastToUser(userId, "positions", {
        eventType: "PositionOpened",
        accountId: result.account.id,
        positionId: result.position.id,
        _entity: result.position,
      });
      broadcastToUser(userId, "account", {
        eventType: "EquityUpdated",
        accountId: result.account.id,
        balance: Number(result.account.balance),
        equity: Number(result.account.equity),
        marginUsed: Number(result.account.margin_used),
        freeMargin: Number(result.account.free_margin),
      });
      return result.order;
    }

    broadcastToUser(userId, "orders", {
      eventType: "OrderPlaced",
      accountId: result.account.id,
      orderId: result.order.id,
      _entity: result.order,
    });
    return result.order;
  });
}

export async function closePosition(
  userId: string,
  positionId: string,
  closeQuantity?: number,
  closeReason: CloseReason = "MANUAL",
  options?: { skipLock?: boolean },
) {
  const exec = async () => {
    const out = await withTransaction(async (client) => {
      const posRes = await client.query(
        `SELECT * FROM positions WHERE id = $1 AND user_id = $2 AND status = 'OPEN' FOR UPDATE`,
        [positionId, userId],
      );
      const pos = posRes.rows[0];
      if (!pos) {
        throw new TradingError("الصفقة غير موجودة أو مغلقة بالفعل.", 404, "POSITION_NOT_FOUND");
      }

      const accRes = await client.query(
        `SELECT ca.*, ct.daily_dd_pct, ct.max_dd_pct, ct.profit_target_pct, ct.profit_split_pct,
                ct.name_ar AS tier_name_ar, ct.name_en AS tier_name_en
         FROM challenge_accounts ca
         JOIN challenge_tiers ct ON ct.id = ca.tier_id
         WHERE ca.id = $1 FOR UPDATE`,
        [pos.account_id],
      );
      const account = accRes.rows[0];
      if (!account) {
        throw new TradingError("الحساب غير موجود.", 404, "ACCOUNT_NOT_FOUND");
      }

      const tick = priceFeed.getTick(pos.symbol);
      const entryPrice = Number(pos.entry_price);
      if (closeReason === "MANUAL" && !isTickFresh(tick, MAX_TICK_AGE_MS)) {
        throw new TradingError(
          "توقفت تغذية الأسعار الحية مؤقتاً. تم تعليق إغلاق الصفقة لحين عودة الاتصال.",
          503,
          "STALE_PRICE",
        );
      }
      const exitPrice = tick && isTickFresh(tick, MAX_TICK_AGE_MS)
        ? pos.side === "BUY"
          ? tick.bid
          : tick.ask
        : entryPrice;

      const totalQty = Number(pos.quantity);
      const qtyToClose =
        closeQuantity && closeQuantity > 0 && closeQuantity < totalQty
          ? closeQuantity
          : totalQty;
      const isFullClose = qtyToClose >= totalQty;
      const contractSize = Number(pos.contract_size);
      const commissionPortion = round2(Number(pos.commission) * (qtyToClose / totalQty));
      const marginPortion = round2(Number(pos.margin) * (qtyToClose / totalQty));

      const grossPnl = calculatePnl(pos.side, entryPrice, exitPrice, qtyToClose, contractSize);
      const netPnl = round2(grossPnl - commissionPortion);

      const openedAtMs = new Date(pos.opened_at || pos.created_at).getTime();
      const holdSeconds = Math.max(0, Math.floor((Date.now() - openedAtMs) / 1000));

      const antiCheat = evaluateTradeAntiCheat({
        grossPnl,
        holdSeconds,
        startingBalance: Number(account.starting_balance),
        profitTargetPct: Number(account.profit_target_pct),
      });

      await client.query(
        `INSERT INTO trades_history (
           position_id, account_id, user_id, symbol, side, quantity,
           entry_price, exit_price, commission, gross_pnl, net_pnl,
           hold_seconds, qualifies_for_target, capped_target_profit,
           close_reason, opened_at, closed_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NOW())`,
        [
          pos.id,
          account.id,
          userId,
          pos.symbol,
          pos.side,
          qtyToClose,
          entryPrice,
          exitPrice,
          commissionPortion,
          grossPnl,
          netPnl,
          holdSeconds,
          antiCheat.qualifiesForTarget,
          antiCheat.cappedTargetProfit,
          closeReason,
          pos.opened_at || pos.created_at,
        ],
      );

      if (isFullClose) {
        await client.query(
          `UPDATE positions SET status = 'CLOSED', unrealized_pnl = 0, updated_at = NOW() WHERE id = $1`,
          [pos.id],
        );
      } else {
        await client.query(
          `UPDATE positions
           SET quantity = $1, margin = $2, commission = $3, updated_at = NOW()
           WHERE id = $4`,
          [
            round2(totalQty - qtyToClose),
            round2(Number(pos.margin) - marginPortion),
            round2(Number(pos.commission) - commissionPortion),
            pos.id,
          ],
        );
      }

      // Recalculate account metrics from authoritative DB rows
      const openRows = await client.query(
        `SELECT margin, unrealized_pnl FROM positions WHERE account_id = $1 AND status = 'OPEN'`,
        [account.id],
      );
      const remainingMargin = round2(
        openRows.rows.reduce((sum, r) => sum + Number(r.margin), 0),
      );
      const remainingUnrealized = round2(
        openRows.rows.reduce((sum, r) => sum + Number(r.unrealized_pnl), 0),
      );

      const qualRes = await client.query(
        `SELECT COALESCE(SUM(capped_target_profit), 0) AS total_qualifying
         FROM trades_history WHERE account_id = $1`,
        [account.id],
      );
      const qualifyingProfit = round2(Number(qualRes.rows[0].total_qualifying || 0));

      const newBalance = round2(Number(account.balance) + grossPnl);
      const newEquity = round2(newBalance + remainingUnrealized);
      const newFreeMargin = round2(newEquity - remainingMargin);
      const newHwm = Math.max(Number(account.high_water_mark), newEquity);

      let nextStatus = account.status;
      let statusChanged: "PASSED" | "FAILED" | null = null;
      let failReason: string | null = account.fail_reason;

      if (account.status === "ACTIVE" && closeReason !== "DAILY_DD" && closeReason !== "MAX_DD") {
        const evalRes = evaluateAccountRules({
          startingBalance: Number(account.starting_balance),
          dailyStartEquity: Number(account.daily_start_equity),
          equity: newEquity,
          qualifyingProfit,
          dailyDdPct: Number(account.daily_dd_pct),
          maxDdPct: Number(account.max_dd_pct),
          profitTargetPct: Number(account.profit_target_pct),
        });
        if (evalRes === "PASSED") {
          nextStatus = "PASSED";
          statusChanged = "PASSED";
        } else if (evalRes === "FAILED_DAILY_DD") {
          nextStatus = "FAILED";
          failReason = "Daily Drawdown";
          statusChanged = "FAILED";
        } else if (evalRes === "FAILED_MAX_DD") {
          nextStatus = "FAILED";
          failReason = "Max Drawdown";
          statusChanged = "FAILED";
        }
      }

      const updRes = await client.query(
        `UPDATE challenge_accounts
         SET balance = $1, equity = $2, margin_used = $3, free_margin = $4,
             high_water_mark = $5, qualifying_profit = $6,
             status = $7, fail_reason = $8,
             passed_at = CASE WHEN $7 = 'PASSED' AND passed_at IS NULL THEN NOW() ELSE passed_at END,
             failed_at = CASE WHEN $7 = 'FAILED' AND failed_at IS NULL THEN NOW() ELSE failed_at END,
             updated_at = NOW()
         WHERE id = $9
         RETURNING *`,
        [
          newBalance,
          newEquity,
          remainingMargin,
          newFreeMargin,
          newHwm,
          qualifyingProfit,
          nextStatus,
          failReason,
          account.id,
        ],
      );

      return {
        accountId: account.id,
        isFullClose,
        positionId: pos.id,
        remainingQuantity: round2(totalQty - qtyToClose),
        grossPnl,
        exitPrice,
        holdSeconds,
        antiCheat,
        account: updRes.rows[0],
        statusChanged,
        failReason,
      };
    });

    broadcastToUser(userId, "positions", {
      eventType: out.isFullClose ? "PositionClosed" : "PositionUpdated",
      accountId: out.accountId,
      positionId: out.positionId,
      quantity: out.remainingQuantity,
    });
    broadcastToUser(userId, "account", {
      eventType: "EquityUpdated",
      accountId: out.accountId,
      balance: Number(out.account.balance),
      equity: Number(out.account.equity),
      marginUsed: Number(out.account.margin_used),
      freeMargin: Number(out.account.free_margin),
    });

    if (out.statusChanged === "PASSED") {
      broadcastToUser(userId, "account", {
        eventType: "ChallengeStatusChanged",
        accountId: out.accountId,
        status: "PASSED",
        message: "مبروك! لقد اجتزت تحدي TeleTrade بنجاح ويمكنك الآن سحب الأرباح.",
      });
    } else if (out.statusChanged === "FAILED") {
      broadcastToUser(userId, "account", {
        eventType: "ChallengeStatusChanged",
        accountId: out.accountId,
        status: "FAILED",
        failReason: out.failReason,
        message: `تم إغلاق الحساب بسبب تجاوز حد الخسارة (${out.failReason}).`,
      });
    }

    return {
      success: true,
      positionId: out.positionId,
      exitPrice: out.exitPrice,
      realizedPnl: out.grossPnl,
      holdSeconds: out.holdSeconds,
      qualifiesForTarget: out.antiCheat.qualifiesForTarget,
      cappedTargetProfit: out.antiCheat.cappedTargetProfit,
      statusChanged: out.statusChanged,
    };
  };

  if (options?.skipLock) return exec();
  return withUserLock(userId, exec);
}

export async function closeAllPositions(
  userId: string,
  accountId: string,
  reason: CloseReason = "MANUAL",
) {
  return withUserLock(userId, async () => {
    const rows = await pool.query(
      `SELECT id FROM positions WHERE account_id = $1 AND user_id = $2 AND status = 'OPEN'`,
      [accountId, userId],
    );
    for (const r of rows.rows) {
      await closePosition(userId, r.id, undefined, reason, { skipLock: true });
    }
    return { success: true, closedCount: rows.rowCount || 0 };
  });
}

export async function modifyPosition(
  userId: string,
  positionId: string,
  mods: { stopLoss?: number | null; takeProfit?: number | null },
) {
  return withUserLock(userId, async () => {
    const res = await withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT * FROM positions WHERE id = $1 AND user_id = $2 AND status = 'OPEN' FOR UPDATE`,
        [positionId, userId],
      );
      const pos = existing.rows[0];
      if (!pos) {
        throw new TradingError("الصفقة غير موجودة.", 404, "POSITION_NOT_FOUND");
      }

      const tick = priceFeed.getTick(pos.symbol);
      const refPrice = tick
        ? pos.side === "BUY"
          ? tick.bid
          : tick.ask
        : Number(pos.entry_price);
      const nextSl = mods.stopLoss !== undefined ? mods.stopLoss : pos.stop_loss != null ? Number(pos.stop_loss) : null;
      const nextTp = mods.takeProfit !== undefined ? mods.takeProfit : pos.take_profit != null ? Number(pos.take_profit) : null;
      validateSlTp(pos.side, refPrice, nextSl, nextTp);

      const upd = await client.query(
        `UPDATE positions SET stop_loss = $1, take_profit = $2, updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [nextSl, nextTp, positionId],
      );
      return formatPositionRow(upd.rows[0]);
    });

    broadcastToUser(userId, "positions", {
      eventType: "PositionUpdated",
      accountId: res.accountId,
      positionId: res.id,
      _entity: res,
    });
    return res;
  });
}

export async function cancelPendingOrder(userId: string, orderId: string) {
  return withUserLock(userId, async () => {
    const upd = await pool.query(
      `UPDATE positions SET status = 'CANCELED', updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND status = 'PENDING'
       RETURNING account_id, id`,
      [orderId, userId],
    );
    if (!upd.rowCount) {
      throw new TradingError("الأمر المعلق غير موجود.", 404, "ORDER_NOT_FOUND");
    }
    broadcastToUser(userId, "orders", {
      eventType: "OrderCanceled",
      accountId: upd.rows[0].account_id,
      orderId: upd.rows[0].id,
    });
    return { success: true };
  });
}

/**
 * Triggered by Risk Engine when a PENDING LIMIT/STOP order hits live market price.
 */
export async function fillPendingOrder(userId: string, orderId: string, fillPrice: number) {
  return withUserLock(userId, async () => {
    const out = await withTransaction(async (client) => {
      const posRes = await client.query(
        `SELECT * FROM positions WHERE id = $1 AND user_id = $2 AND status = 'PENDING' FOR UPDATE`,
        [orderId, userId],
      );
      const pos = posRes.rows[0];
      if (!pos) return null;

      const accRes = await client.query(
        `SELECT * FROM challenge_accounts WHERE id = $1 FOR UPDATE`,
        [pos.account_id],
      );
      const account = accRes.rows[0];
      if (!account || account.status !== "ACTIVE") {
        await client.query(`UPDATE positions SET status = 'CANCELED', updated_at = NOW() WHERE id = $1`, [orderId]);
        return { canceled: true, accountId: pos.account_id, orderId };
      }

      const margin = calculateMargin(fillPrice, Number(pos.quantity), Number(pos.contract_size), Number(account.leverage));
      const commission = Number(pos.commission || 0);
      if (margin + commission > Number(account.free_margin)) {
        await client.query(`UPDATE positions SET status = 'CANCELED', updated_at = NOW() WHERE id = $1`, [orderId]);
        return { canceled: true, accountId: account.id, orderId };
      }

      const updPos = await client.query(
        `UPDATE positions
         SET status = 'OPEN', entry_price = $1, margin = $2, unrealized_pnl = 0, opened_at = NOW(), updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [fillPrice, margin, orderId],
      );

      const newBalance = round2(Number(account.balance) - commission);
      const newEquity = round2(Number(account.equity) - commission);
      const newMarginUsed = round2(Number(account.margin_used) + margin);
      const newFreeMargin = round2(newEquity - newMarginUsed);

      await client.query(
        `UPDATE challenge_accounts
         SET balance = $1, equity = $2, margin_used = $3, free_margin = $4, updated_at = NOW()
         WHERE id = $5`,
        [newBalance, newEquity, newMarginUsed, newFreeMargin, account.id],
      );

      return {
        canceled: false,
        accountId: account.id,
        orderId,
        order: formatOrderRow(updPos.rows[0]),
        position: formatPositionRow(updPos.rows[0]),
        balance: newBalance,
        equity: newEquity,
        marginUsed: newMarginUsed,
        freeMargin: newFreeMargin,
      };
    });

    if (!out) return;
    if (out.canceled) {
      broadcastToUser(userId, "orders", {
        eventType: "OrderCanceled",
        accountId: out.accountId,
        orderId: out.orderId,
      });
      return;
    }

    broadcastToUser(userId, "orders", {
      eventType: "OrderFilled",
      accountId: out.accountId,
      orderId: out.orderId,
      _entity: out.order,
    });
    broadcastToUser(userId, "positions", {
      eventType: "PositionOpened",
      accountId: out.accountId,
      positionId: out.orderId,
      _entity: out.position,
    });
    broadcastToUser(userId, "account", {
      eventType: "EquityUpdated",
      accountId: out.accountId,
      balance: out.balance,
      equity: out.equity,
      marginUsed: out.marginUsed,
      freeMargin: out.freeMargin,
    });
  });
}
