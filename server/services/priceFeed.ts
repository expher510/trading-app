import { EventEmitter } from "node:events";

export const MAX_TICK_AGE_MS = 15_000;

export interface MarketTick {
  symbol: string;
  bid: number;
  ask: number;
  timestamp: number;
  source?: string;
}

export function isTickFresh(
  tick: MarketTick | undefined,
  maxAgeMs = MAX_TICK_AGE_MS,
  now = Date.now(),
): boolean {
  if (!tick) return false;
  if (!Number.isFinite(tick.bid) || tick.bid <= 0) return false;
  if (!Number.isFinite(tick.ask) || tick.ask <= 0) return false;
  if (!Number.isFinite(tick.timestamp) || tick.timestamp <= 0) return false;
  return now - tick.timestamp <= maxAgeMs;
}

export interface SymbolSpec {
  id: string;
  name: string;
  displayName: string;
  category: "METALS" | "FOREX" | "CRYPTO";
  contractSize: number;
  tickSize: number;
  tickValue: number;
  marginPercent: number;
  maxLeverage: number;
  commission: number;
  swapLong: number;
  swapShort: number;
  tradingHoursStart: string | null;
  tradingHoursEnd: string | null;
  isActive: boolean;
}

// Crypto & Spot mappings via Binance bookTicker / klines (fallback only when MT5_STRICT_MODE != true)
export const CRYPTO_MAP: Record<string, string> = {
  BTCUSD: "BTCUSDT",
  ETHUSD: "ETHUSDT",
  SOLUSD: "SOLUSDT",
  BNBUSD: "BNBUSDT",
  XRPUSD: "XRPUSDT",
  ADAUSD: "ADAUSDT",
  XAUUSD: "PAXGUSDT",
  EURUSD: "EURUSDT",
};

const BINANCE_PRIMARY_SYMBOLS = new Set([
  "BTCUSD",
  "ETHUSD",
  "SOLUSD",
  "BNBUSD",
  "XRPUSD",
  "ADAUSD",
]);

const TV_FOREX_TICKERS: Record<string, string> = {
  "FX:EURUSD": "EURUSD",
  "FX:GBPUSD": "GBPUSD",
  "FX:USDJPY": "USDJPY",
  "FX:AUDUSD": "AUDUSD",
  "FX:USDCAD": "USDCAD",
  "FX:USDCHF": "USDCHF",
  "FX:CADJPY": "CADJPY",
};

const YAHOO_MAP: Record<string, string> = {
  XAUUSD: "GC=F",
  EURUSD: "EURUSD=X",
  GBPUSD: "GBPUSD=X",
  USDJPY: "JPY=X",
  AUDUSD: "AUDUSD=X",
  USDCAD: "CAD=X",
  USDCHF: "CHF=X",
  CADJPY: "CADJPY=X",
};

const YAHOO_TF_CONFIG: Record<string, { interval: string; range: string; aggregate4h?: boolean }> = {
  "1m": { interval: "1m", range: "1d" },
  "5m": { interval: "5m", range: "5d" },
  "15m": { interval: "15m", range: "5d" },
  "30m": { interval: "30m", range: "1mo" },
  "1h": { interval: "60m", range: "1mo" },
  "4h": { interval: "60m", range: "3mo", aggregate4h: true },
  "1d": { interval: "1d", range: "1y" },
  "1w": { interval: "1wk", range: "5y" },
};

export const SYMBOLS: SymbolSpec[] = [
  {
    id: "XAUUSD",
    name: "XAUUSD",
    displayName: "الذهب / USD",
    category: "METALS",
    contractSize: 100,
    tickSize: 0.01,
    tickValue: 1,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 5,
    swapLong: -2.5,
    swapShort: 0.5,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "EURUSD",
    name: "EURUSD",
    displayName: "EUR/USD",
    category: "FOREX",
    contractSize: 100000,
    tickSize: 0.00001,
    tickValue: 1,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 7,
    swapLong: -2.5,
    swapShort: 0.5,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "GBPUSD",
    name: "GBPUSD",
    displayName: "GBP/USD",
    category: "FOREX",
    contractSize: 100000,
    tickSize: 0.00001,
    tickValue: 1,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 7,
    swapLong: -2.5,
    swapShort: 0.5,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "USDJPY",
    name: "USDJPY",
    displayName: "USD/JPY",
    category: "FOREX",
    contractSize: 100000,
    tickSize: 0.001,
    tickValue: 1,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 7,
    swapLong: 0.5,
    swapShort: -2.5,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "AUDUSD",
    name: "AUDUSD",
    displayName: "AUD/USD",
    category: "FOREX",
    contractSize: 100000,
    tickSize: 0.00001,
    tickValue: 1,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 7,
    swapLong: -2,
    swapShort: 0.3,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "USDCAD",
    name: "USDCAD",
    displayName: "USD/CAD",
    category: "FOREX",
    contractSize: 100000,
    tickSize: 0.00001,
    tickValue: 1,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 7,
    swapLong: -1.5,
    swapShort: 0.2,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "USDCHF",
    name: "USDCHF",
    displayName: "USD/CHF",
    category: "FOREX",
    contractSize: 100000,
    tickSize: 0.00001,
    tickValue: 1,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 7,
    swapLong: 0.3,
    swapShort: -2,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "CADJPY",
    name: "CADJPY",
    displayName: "CAD/JPY",
    category: "FOREX",
    contractSize: 100000,
    tickSize: 0.001,
    tickValue: 1,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 7,
    swapLong: 0.2,
    swapShort: -1.8,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "BTCUSD",
    name: "BTCUSD",
    displayName: "Bitcoin",
    category: "CRYPTO",
    contractSize: 1,
    tickSize: 0.01,
    tickValue: 0.01,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 0,
    swapLong: 0,
    swapShort: 0,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "ETHUSD",
    name: "ETHUSD",
    displayName: "Ethereum",
    category: "CRYPTO",
    contractSize: 1,
    tickSize: 0.01,
    tickValue: 0.01,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 0,
    swapLong: 0,
    swapShort: 0,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "SOLUSD",
    name: "SOLUSD",
    displayName: "Solana",
    category: "CRYPTO",
    contractSize: 1,
    tickSize: 0.01,
    tickValue: 0.01,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 0,
    swapLong: 0,
    swapShort: 0,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "BNBUSD",
    name: "BNBUSD",
    displayName: "BNB",
    category: "CRYPTO",
    contractSize: 1,
    tickSize: 0.01,
    tickValue: 0.01,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 0,
    swapLong: 0,
    swapShort: 0,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "XRPUSD",
    name: "XRPUSD",
    displayName: "XRP",
    category: "CRYPTO",
    contractSize: 1,
    tickSize: 0.0001,
    tickValue: 0.0001,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 0,
    swapLong: 0,
    swapShort: 0,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
  {
    id: "ADAUSD",
    name: "ADAUSD",
    displayName: "Cardano",
    category: "CRYPTO",
    contractSize: 1,
    tickSize: 0.0001,
    tickValue: 0.0001,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 0,
    swapLong: 0,
    swapShort: 0,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  },
];

const symbolLookup = new Map<string, SymbolSpec>(SYMBOLS.map((s) => [s.name, s]));

export interface CandleBar {
  time: number;
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

class PriceFeedService extends EventEmitter {
  private latestTicks = new Map<string, MarketTick>();
  private candleCache = new Map<string, { data: CandleBar[]; expiry: number }>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private isPolling = false;
  private lastSuccessAt = 0;
  private lastMt5TickAt = 0;
  private mt5Connected = false;

  private getMt5BridgeUrl(): string {
    return (process.env.MT5_BRIDGE_URL || "").trim().replace(/\/$/, "");
  }

  private getMt5BridgeHeaders(): Record<string, string> {
    const token = (process.env.MT5_BRIDGE_TOKEN || "").trim();
    return token ? { "X-Bridge-Token": token } : {};
  }

  private isStrictMode(): boolean {
    return String(process.env.MT5_STRICT_MODE || "").toLowerCase() === "true";
  }

  private isStrictCrypto(): boolean {
    return String(process.env.MT5_STRICT_CRYPTO || "").toLowerCase() === "true";
  }

  getSymbols(): SymbolSpec[] {
    return SYMBOLS;
  }

  getSymbolSpec(symbol: string): SymbolSpec | undefined {
    return symbolLookup.get(symbol.toUpperCase());
  }

  getTick(symbol: string): MarketTick | undefined {
    return this.latestTicks.get(symbol.toUpperCase());
  }

  getAllTicks(): Record<string, MarketTick> {
    const out: Record<string, MarketTick> = {};
    for (const [k, v] of this.latestTicks.entries()) {
      out[k] = v;
    }
    return out;
  }

  getHealth() {
    const mt5Configured = Boolean(this.getMt5BridgeUrl());
    const strictMode = this.isStrictMode();
    const mt5Fresh = this.mt5Connected && this.lastMt5TickAt > 0 && Date.now() - this.lastMt5TickAt <= MAX_TICK_AGE_MS;
    const status = strictMode && mt5Configured
      ? mt5Fresh
        ? "ok"
        : "degraded"
      : this.latestTicks.size > 0
        ? "ok"
        : "warming";

    return {
      status,
      symbolCount: this.latestTicks.size,
      mt5Configured,
      mt5Connected: mt5Fresh,
      strictMode,
      primarySource: mt5Fresh ? "MT5 Live" : "Market Fallback",
      lastMt5UpdateAt: this.lastMt5TickAt > 0 ? new Date(this.lastMt5TickAt).toISOString() : null,
      lastUpdateAt: this.lastSuccessAt > 0 ? new Date(this.lastSuccessAt).toISOString() : null,
      ageMs: this.lastSuccessAt > 0 ? Date.now() - this.lastSuccessAt : null,
    };
  }

  injectTick(tick: MarketTick): void {
    this.latestTicks.set(tick.symbol.toUpperCase(), {
      ...tick,
      symbol: tick.symbol.toUpperCase(),
    });
  }

  private defaultSpread(symbol: string): number {
    if (symbol.includes("JPY")) return 0.015;
    if (symbol === "XAUUSD") return 0.25;
    return 0.00012;
  }

  async pollOnce(): Promise<Record<string, MarketTick>> {
    if (this.isPolling) return this.getAllTicks();
    this.isPolling = true;
    const now = Date.now();
    const updated: Record<string, MarketTick> = {};
    const mt5Provided = new Set<string>();
    const strictMode = this.isStrictMode();
    const strictCrypto = this.isStrictCrypto();

    try {
      const mt5Url = this.getMt5BridgeUrl();
      if (mt5Url) {
        try {
          const mt5Res = await fetch(`${mt5Url}/ticks`, {
            headers: this.getMt5BridgeHeaders(),
            signal: AbortSignal.timeout(2500),
          });
          if (mt5Res.ok) {
            const mt5Ticks = (await mt5Res.json()) as Record<string, any>;
            let gotAny = false;
            for (const [sym, t] of Object.entries(mt5Ticks)) {
              const bid = Number(t?.bid);
              const ask = Number(t?.ask);
              if (Number.isFinite(bid) && bid > 0 && Number.isFinite(ask) && ask > 0) {
                const upper = sym.toUpperCase();
                // Stamp arrival time as server receipt time so local freshness reflects live bridge updates
                const tick: MarketTick = {
                  symbol: upper,
                  bid,
                  ask,
                  timestamp: now,
                  source: "MT5 Live",
                };
                this.latestTicks.set(upper, tick);
                updated[upper] = tick;
                mt5Provided.add(upper);
                gotAny = true;
              }
            }
            this.mt5Connected = gotAny;
            if (gotAny) this.lastMt5TickAt = now;
          } else {
            this.mt5Connected = false;
          }
        } catch (err: any) {
          this.mt5Connected = false;
          console.warn("[PriceFeed] MT5 tick fetch failed:", err?.message || err);
        }
      } else {
        this.mt5Connected = false;
      }

      // In MT5_STRICT_MODE, Forex & Metals come EXCLUSIVELY from MT5 (never substituted).
      const allowExternalFallback = !strictMode || !mt5Url;
      const allowCryptoBinance = !strictCrypto || allowExternalFallback;

      const jobs: Promise<void>[] = [];

      if (allowCryptoBinance) {
        jobs.push(
          (async () => {
            try {
              const binanceRes = await fetch("https://api.binance.com/api/v3/ticker/bookTicker", {
                signal: AbortSignal.timeout(3500),
              });
              if (!binanceRes.ok) return;
              const bookTicks = (await binanceRes.json()) as Array<any>;
              const lookup = new Map<string, any>();
              for (const item of bookTicks) lookup.set(item.symbol, item);

              for (const [sym, bPair] of Object.entries(CRYPTO_MAP)) {
                if (mt5Provided.has(sym)) continue;
                // In strict mode, skip PAXGUSDT / EURUSDT proxies for XAUUSD / EURUSD
                if (!allowExternalFallback && !BINANCE_PRIMARY_SYMBOLS.has(sym)) continue;
                const item = lookup.get(bPair);
                if (!item) continue;
                const bid = parseFloat(item.bidPrice);
                const ask = parseFloat(item.askPrice);
                if (Number.isFinite(bid) && bid > 0 && Number.isFinite(ask) && ask > 0) {
                  const tick: MarketTick = {
                    symbol: sym,
                    bid,
                    ask,
                    timestamp: now,
                    source: "Binance Live",
                  };
                  this.latestTicks.set(sym, tick);
                  updated[sym] = tick;
                }
              }
            } catch (err: any) {
              console.warn("[PriceFeed] Binance tick fetch failed:", err?.message || err);
            }
          })(),
        );
      }

      if (allowExternalFallback) {
        jobs.push(
          (async () => {
            const needed = Object.keys(TV_FOREX_TICKERS).filter(
              (ticker) => !mt5Provided.has(TV_FOREX_TICKERS[ticker]!),
            );
            if (needed.length === 0) return;

            try {
              const tvRes = await fetch("https://scanner.tradingview.com/forex/scan", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  symbols: { tickers: needed },
                  columns: ["bid", "ask", "close"],
                }),
                signal: AbortSignal.timeout(3500),
              });
              if (!tvRes.ok) return;
              const tvData = (await tvRes.json()) as { data?: Array<{ s: string; d: number[] }> };
              for (const row of tvData.data || []) {
                const sym = TV_FOREX_TICKERS[row.s];
                if (!sym || mt5Provided.has(sym)) continue;
                const rawBid = Number(row.d?.[0]);
                const rawAsk = Number(row.d?.[1]);
                const rawClose = Number(row.d?.[2]);
                const spread = this.defaultSpread(sym);
                const bid =
                  Number.isFinite(rawBid) && rawBid > 0
                    ? rawBid
                    : Number.isFinite(rawClose) && rawClose > 0
                      ? rawClose - spread / 2
                      : 0;
                const ask =
                  Number.isFinite(rawAsk) && rawAsk > 0
                    ? rawAsk
                    : bid > 0
                      ? bid + spread
                      : 0;
                if (bid > 0 && ask > 0) {
                  const digits = sym.includes("JPY") ? 3 : 5;
                  const tick: MarketTick = {
                    symbol: sym,
                    bid: Number(bid.toFixed(digits)),
                    ask: Number(ask.toFixed(digits)),
                    timestamp: now,
                    source: "TradingView Live",
                  };
                  this.latestTicks.set(sym, tick);
                  updated[sym] = tick;
                }
              }
            } catch (err: any) {
              console.warn("[PriceFeed] TradingView forex scanner failed:", err?.message || err);
            }
          })(),
        );
      }

      if (jobs.length > 0) {
        await Promise.allSettled(jobs);
      }

      if (Object.keys(updated).length > 0) {
        this.lastSuccessAt = now;
        this.emit("ticks", updated);
      }
    } finally {
      this.isPolling = false;
    }

    return this.getAllTicks();
  }

  private async fetchYahooCandles(
    symbol: string,
    yahooSymbol: string,
    timeframe: string,
    limit: number,
  ): Promise<CandleBar[]> {
    const conf = YAHOO_TF_CONFIG[timeframe] || { interval: timeframe, range: "5d" };
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${conf.interval}&range=${conf.range}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as any;
    const res0 = data?.chart?.result?.[0];
    if (!res0?.timestamp || !res0?.indicators?.quote?.[0]) return [];

    const timestamps: number[] = res0.timestamp;
    const quote = res0.indicators.quote[0];
    const opens = quote.open || [];
    const highs = quote.high || [];
    const lows = quote.low || [];
    const closes = quote.close || [];
    const volumes = quote.volume || [];
    const digits = symbol.includes("JPY") ? 3 : symbol === "XAUUSD" ? 2 : 5;

    const raw: CandleBar[] = [];
    let prevClose: number | null = null;
    for (let i = 0; i < timestamps.length; i++) {
      const t = timestamps[i]!;
      const c = closes[i];
      if (!t || c == null) continue;
      const o = opens[i] ?? prevClose ?? c;
      const h = highs[i] ?? Math.max(o, c);
      const l = lows[i] ?? Math.min(o, c);
      prevClose = c;
      raw.push({
        time: t,
        timestamp: t * 1000,
        open: Number(Number(o).toFixed(digits)),
        high: Number(Number(h).toFixed(digits)),
        low: Number(Number(l).toFixed(digits)),
        close: Number(Number(c).toFixed(digits)),
        volume: Number(volumes[i] || 0),
      });
    }

    if (conf.aggregate4h && raw.length > 0) {
      const bucketSec = 4 * 3600;
      const agg: CandleBar[] = [];
      let curBucket: CandleBar[] = [];
      let curBucketTime = 0;

      const flush = () => {
        if (curBucket.length === 0) return;
        agg.push({
          time: curBucketTime,
          timestamp: curBucketTime * 1000,
          open: curBucket[0]!.open,
          high: Math.max(...curBucket.map((b) => b.high)),
          low: Math.min(...curBucket.map((b) => b.low)),
          close: curBucket[curBucket.length - 1]!.close,
          volume: curBucket.reduce((s, b) => s + b.volume, 0),
        });
      };

      for (const bar of raw) {
        const bucket = bar.time - (bar.time % bucketSec);
        if (curBucket.length === 0) {
          curBucketTime = bucket;
          curBucket.push(bar);
        } else if (bucket === curBucketTime) {
          curBucket.push(bar);
        } else {
          flush();
          curBucketTime = bucket;
          curBucket = [bar];
        }
      }
      flush();
      return agg.slice(-limit);
    }

    return raw.slice(-limit);
  }

  private async fetchMt5Candles(symbol: string, timeframe: string, limit: number): Promise<CandleBar[]> {
    const mt5Url = this.getMt5BridgeUrl();
    if (!mt5Url) return [];
    const url = `${mt5Url}/candles?symbol=${encodeURIComponent(symbol)}&tf=${encodeURIComponent(timeframe)}&count=${limit}`;
    const res = await fetch(url, {
      headers: this.getMt5BridgeHeaders(),
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data
      .filter((c: any) => c && typeof c.open === "number" && c.open > 0 && c.close > 0)
      .map((c: any) => ({
        time: c.time,
        timestamp: c.time * 1000,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume || 0,
      }));
  }

  async getCandles(symbolRaw: string, timeframe: string, limitRaw: number): Promise<CandleBar[]> {
    const symbol = symbolRaw.toUpperCase();
    const limit = Math.min(Math.max(Number(limitRaw) || 200, 50), 1000);
    const cacheKey = `${symbol}_${timeframe}_${limit}`;
    const cached = this.candleCache.get(cacheKey);
    const now = Date.now();
    if (cached && now < cached.expiry) {
      return cached.data;
    }

    const mt5Url = this.getMt5BridgeUrl();
    const strictMode = this.isStrictMode() && Boolean(mt5Url);
    let candles: CandleBar[] = [];

    // Always try MT5 first when configured (authoritative source for Forex, Metals, and broker-offered Crypto)
    if (mt5Url && (!BINANCE_PRIMARY_SYMBOLS.has(symbol) || this.isStrictCrypto())) {
      try {
        candles = await this.fetchMt5Candles(symbol, timeframe, limit);
      } catch (err: any) {
        console.warn(`[PriceFeed] MT5 candle fetch failed for ${symbol}:`, err?.message || err);
      }
    }

    if (candles.length === 0 && !strictMode && CRYPTO_MAP[symbol]) {
      try {
        const binancePair = CRYPTO_MAP[symbol]!;
        const url = `https://api.binance.com/api/v3/klines?symbol=${binancePair}&interval=${encodeURIComponent(timeframe)}&limit=${limit}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (res.ok) {
          const data = (await res.json()) as any[];
          candles = data.map((r) => ({
            time: Math.floor(r[0] / 1000),
            timestamp: Number(r[0]),
            open: parseFloat(r[1]),
            high: parseFloat(r[2]),
            low: parseFloat(r[3]),
            close: parseFloat(r[4]),
            volume: parseFloat(r[5]),
          }));
        }
      } catch (err: any) {
        console.warn(`[PriceFeed] Binance candle fetch failed for ${symbol}:`, err?.message || err);
      }
    }

    // Even in strict mode, allow Binance klines for pure crypto if MT5_STRICT_CRYPTO is false
    if (candles.length === 0 && strictMode && !this.isStrictCrypto() && BINANCE_PRIMARY_SYMBOLS.has(symbol)) {
      try {
        const binancePair = CRYPTO_MAP[symbol]!;
        const url = `https://api.binance.com/api/v3/klines?symbol=${binancePair}&interval=${encodeURIComponent(timeframe)}&limit=${limit}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (res.ok) {
          const data = (await res.json()) as any[];
          candles = data.map((r) => ({
            time: Math.floor(r[0] / 1000),
            timestamp: Number(r[0]),
            open: parseFloat(r[1]),
            high: parseFloat(r[2]),
            low: parseFloat(r[3]),
            close: parseFloat(r[4]),
            volume: parseFloat(r[5]),
          }));
        }
      } catch {
        // ignore
      }
    }

    if (candles.length === 0 && !strictMode && YAHOO_MAP[symbol]) {
      try {
        candles = await this.fetchYahooCandles(symbol, YAHOO_MAP[symbol]!, timeframe, limit);
      } catch (err: any) {
        console.warn(`[PriceFeed] Yahoo candle fetch failed for ${symbol}:`, err?.message || err);
      }
    }

    if (candles.length > 0) {
      this.candleCache.set(cacheKey, { data: candles, expiry: now + 5000 });
      return candles;
    }

    return cached?.data ?? [];
  }

  start(intervalMs?: number): void {
    if (this.pollTimer) return;
    const ms = intervalMs ?? (this.getMt5BridgeUrl() ? 500 : 1500);
    this.pollOnce().catch(() => {});
    this.pollTimer = setInterval(() => {
      this.pollOnce().catch(() => {});
    }, ms);
    console.log(
      `[PriceFeed] Live feed polling started (${ms}ms, mt5=${this.getMt5BridgeUrl() ? "configured" : "off"}, strict=${this.isStrictMode()})`,
    );
  }

  stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}

export const priceFeed = new PriceFeedService();
