import { describe, expect, it } from "vitest";
import { isTickFresh, MAX_TICK_AGE_MS } from "../services/priceFeed.js";

describe("PriceFeed freshness guard", () => {
  it("accepts valid ticks within maxAgeMs", () => {
    const now = 1_700_000_000_000;
    expect(
      isTickFresh(
        { symbol: "XAUUSD", bid: 2700.1, ask: 2700.3, timestamp: now - 2_000 },
        MAX_TICK_AGE_MS,
        now,
      ),
    ).toBe(true);
  });

  it("rejects stale ticks older than maxAgeMs", () => {
    const now = 1_700_000_000_000;
    expect(
      isTickFresh(
        { symbol: "XAUUSD", bid: 2700.1, ask: 2700.3, timestamp: now - MAX_TICK_AGE_MS - 1 },
        MAX_TICK_AGE_MS,
        now,
      ),
    ).toBe(false);
  });

  it("rejects missing or invalid bid/ask ticks", () => {
    const now = 1_700_000_000_000;
    expect(isTickFresh(undefined, MAX_TICK_AGE_MS, now)).toBe(false);
    expect(isTickFresh({ symbol: "EURUSD", bid: 0, ask: 1.05, timestamp: now }, MAX_TICK_AGE_MS, now)).toBe(false);
    expect(isTickFresh({ symbol: "EURUSD", bid: 1.05, ask: -1, timestamp: now }, MAX_TICK_AGE_MS, now)).toBe(false);
  });
});
