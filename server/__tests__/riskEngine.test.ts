import { describe, expect, it } from "vitest";
import {
  calculateMargin,
  calculatePnl,
  evaluateAccountRules,
  evaluateTradeAntiCheat,
} from "../services/tradingEngine.js";

describe("TeleTrade Risk Engine & Anti-Cheat Rules", () => {
  it("calculates PnL and margin accurately", () => {
    expect(calculatePnl("BUY", 2700, 2710, 0.1, 100)).toBe(100);
    expect(calculatePnl("SELL", 2710, 2700, 0.1, 100)).toBe(100);
    expect(calculatePnl("BUY", 2700, 2690, 0.1, 100)).toBe(-100);
    expect(calculateMargin(2700, 0.1, 100, 100)).toBe(270);
  });

  it("excludes winning trades held under 30 seconds from profit target", () => {
    const res = evaluateTradeAntiCheat({
      grossPnl: 250,
      holdSeconds: 18,
      startingBalance: 5000,
      profitTargetPct: 10,
    });
    expect(res.qualifiesForTarget).toBe(false);
    expect(res.holdTooShort).toBe(true);
    expect(res.cappedTargetProfit).toBe(0);
  });

  it("still counts losses held under 30 seconds against target progress", () => {
    const res = evaluateTradeAntiCheat({
      grossPnl: -80,
      holdSeconds: 10,
      startingBalance: 5000,
      profitTargetPct: 10,
    });
    expect(res.qualifiesForTarget).toBe(false);
    expect(res.cappedTargetProfit).toBe(-80);
  });

  it("caps single winning trade at 40% of required profit target (consistency rule)", () => {
    // $5,000 account, 10% target = $500 => 40% cap = $200
    const res = evaluateTradeAntiCheat({
      grossPnl: 380,
      holdSeconds: 120,
      startingBalance: 5000,
      profitTargetPct: 10,
    });
    expect(res.qualifiesForTarget).toBe(true);
    expect(res.wasCapped).toBe(true);
    expect(res.maxPerTradeProfit).toBe(200);
    expect(res.cappedTargetProfit).toBe(200);
  });

  it("triggers Daily Drawdown (3%) failure", () => {
    expect(
      evaluateAccountRules({
        startingBalance: 5000,
        dailyStartEquity: 5100,
        equity: 4947, // exactly 3% below 5100
        qualifyingProfit: 0,
        dailyDdPct: 3,
        maxDdPct: 5,
        profitTargetPct: 10,
      }),
    ).toBe("FAILED_DAILY_DD");
  });

  it("triggers Max Drawdown (5%) failure", () => {
    expect(
      evaluateAccountRules({
        startingBalance: 5000,
        dailyStartEquity: 4800,
        equity: 4750, // 5% below 5000, ~1.04% below dailyStartEquity
        qualifyingProfit: 0,
        dailyDdPct: 3,
        maxDdPct: 5,
        profitTargetPct: 10,
      }),
    ).toBe("FAILED_MAX_DD");
  });

  it("marks PASSED only when BOTH equity and qualifying profit hit 10% target", () => {
    // Equity hit 5500, but qualifying profit only 200 (violated consistency or <30s)
    expect(
      evaluateAccountRules({
        startingBalance: 5000,
        dailyStartEquity: 5000,
        equity: 5500,
        qualifyingProfit: 200,
        dailyDdPct: 3,
        maxDdPct: 5,
        profitTargetPct: 10,
      }),
    ).toBe("ACTIVE");

    // Both equity and qualifying profit reached $500 target
    expect(
      evaluateAccountRules({
        startingBalance: 5000,
        dailyStartEquity: 5300,
        equity: 5500,
        qualifyingProfit: 500,
        dailyDdPct: 3,
        maxDdPct: 5,
        profitTargetPct: 10,
      }),
    ).toBe("PASSED");
  });
});
