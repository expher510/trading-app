/**
 * TeleTrade Server-Authoritative API Client
 *
 * Preserves live market-data endpoints (/api/market-data/*) for charts & MQ5 feed,
 * and routes ALL trading, accounts, challenge payments, and payouts through
 * the authenticated TeleTrade backend.
 */
import type { DrawingLine } from "../pages/trading/constants.ts";
import { getAuthHeaders } from "./auth.ts";
import { getHistory, getSeedPrice } from "./demo/candles.ts";
import { DEMO_SYMBOLS } from "./demo/instruments.ts";
import type { Account, Candle, Order, PlaceOrderInput, Position } from "./schemas.ts";

export const API_BASE = "";

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 0, code = "API_ERROR") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...getAuthHeaders(),
    ...((opts.headers as Record<string, string>) || {}),
  };

  const res = await fetch(path, { ...opts, headers });
  const json = await res.json().catch(() => null);

  if (!res.ok) {
    const code = json?.error?.code || json?.error || "API_ERROR";
    const msg =
      json?.error?.message ||
      json?.message ||
      (typeof json?.error === "string" ? json.error : res.statusText);
    throw new ApiError(msg, res.status, String(code));
  }

  return json as T;
}

// Chart drawings persistence (localStorage per symbol)
const DRAW_KEY = (symbol: string) => `tt_drawings_${symbol}`;
function readDrawings(symbol: string): DrawingLine[] {
  try {
    return JSON.parse(localStorage.getItem(DRAW_KEY(symbol)) ?? "[]");
  } catch {
    return [];
  }
}
function writeDrawings(symbol: string, list: DrawingLine[]): void {
  try {
    localStorage.setItem(DRAW_KEY(symbol), JSON.stringify(list));
  } catch {
    // ignore
  }
}

const chartDrawings = {
  list: (symbol: string) => Promise.resolve(readDrawings(symbol)),
  save: (symbol: string, _tf: string, drawing: DrawingLine) => {
    const list = readDrawings(symbol).filter((d) => d.id !== drawing.id);
    list.push(drawing);
    writeDrawings(symbol, list);
    return Promise.resolve({ saved: true });
  },
  remove: (drawingId: string) => {
    for (const s of DEMO_SYMBOLS) {
      writeDrawings(s.name, readDrawings(s.name).filter((d) => d.id !== drawingId));
    }
    return Promise.resolve({ deleted: true });
  },
  clear: (symbol: string) => {
    writeDrawings(symbol, []);
    return Promise.resolve({ cleared: true });
  },
};

export interface ChallengeTier {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string | null;
  accountSize: number;
  priceUsd: number;
  dailyDdPct: number;
  maxDdPct: number;
  profitTargetPct: number;
  profitSplitPct: number;
  maxLeverage: number;
  sortOrder: number;
}

export interface PayoutRequestRecord {
  id: string;
  accountId: string;
  tierNameAr?: string;
  startingBalance?: number;
  amount: number;
  walletAddress: string;
  network: string;
  status: string;
  adminNote?: string | null;
  createdAt: string;
  processedAt?: string | null;
}

const teletradeApi = {
  // ── Market Data (Preserved MQ5 + Binance Feed) ──
  getSymbols: async () => {
    try {
      const res = await fetch("/api/market-data/symbols");
      if (res.ok) return await res.json();
    } catch {
      // fallback
    }
    return DEMO_SYMBOLS;
  },

  getCandles: async (
    symbol: string,
    timeframe: string,
    limit?: number,
    _range?: { fromMs: number; toMs: number },
  ): Promise<Candle[]> => {
    try {
      const res = await fetch(
        `/api/market-data/candles/${symbol}?timeframe=${encodeURIComponent(timeframe)}&limit=${limit || 200}`,
      );
      if (res.ok) {
        const json = await res.json();
        const candles = Array.isArray(json) ? json : json.candles;
        if (candles && candles.length > 0) return candles;
      }
    } catch {
      // fallback to bundled historical OHLC only if feed unreachable
    }
    return getHistory(symbol, timeframe, limit);
  },

  getCandlesWithMeta: async (
    symbol: string,
    timeframe: string,
    limit?: number,
    _range?: { fromMs: number; toMs: number },
  ) => {
    try {
      const res = await fetch(
        `/api/market-data/candles/${symbol}?timeframe=${encodeURIComponent(timeframe)}&limit=${limit || 200}`,
      );
      if (res.ok) {
        const json = await res.json();
        const candles = Array.isArray(json) ? json : json.candles;
        if (candles && candles.length > 0) {
          return {
            candles,
            metadata: json.metadata || {
              isPartial: false,
              backfillQueued: false,
              historicalCoverageStart: candles[0]?.time ?? null,
            },
          };
        }
      }
    } catch {
      // fallback
    }
    const candles = getHistory(symbol, timeframe, limit);
    return {
      candles,
      metadata: { isPartial: false, backfillQueued: false, historicalCoverageStart: null },
    };
  },

  getTick: async (symbol: string) => {
    try {
      const res = await fetch(`/api/market-data/ticks/${symbol}`);
      if (res.ok) {
        const t = await res.json();
        if (t && t.bid > 0) {
          return { symbol, bid: t.bid, ask: t.ask, timestamp: t.timestamp || Date.now() };
        }
      }
    } catch {
      // fallback
    }
    const seed = getSeedPrice(symbol);
    return seed > 0 ? { symbol, bid: seed, ask: seed, timestamp: Date.now() } : null;
  },

  getMarketDataHealth: async () => {
    try {
      const res = await fetch("/api/market-data/health");
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return { status: "warming" };
  },

  getEconomicCalendar: (_currencies?: string[], _from?: string, _to?: string) =>
    Promise.resolve([] as any[]),

  // ── Accounts (Server-Authoritative) ──
  getMyAccounts: async (): Promise<Account[]> => {
    try {
      return await apiFetch<Account[]>("/api/accounts");
    } catch {
      return [];
    }
  },

  getAccount: async (accountId: string): Promise<Account> => {
    const accounts = await teletradeApi.getMyAccounts();
    const found = accounts.find((a) => a.id === accountId) ?? accounts[0];
    if (!found) {
      throw new ApiError("الحساب غير موجود.", 404, "ACCOUNT_NOT_FOUND");
    }
    return found;
  },

  getAccountMetrics: async (accountId: string) => {
    return apiFetch<any>(`/api/accounts/${encodeURIComponent(accountId)}/metrics`);
  },

  getEquityHistory: (_accountId?: string) => Promise.resolve([]),
  getLedger: (_accountId?: string, _page?: number) =>
    Promise.resolve({ data: [], total: 0, page: 1, pageSize: 50, totalPages: 0 }),
  getAccountStats: (_accountId?: string) =>
    Promise.resolve({
      totalTrades: 0,
      winRate: 0,
      avgWin: 0,
      avgLoss: 0,
      profitFactor: 0,
      bestTrade: 0,
      worstTrade: 0,
    }),

  // ── Trading Orders & Positions (Server-Authoritative) ──
  placeOrder: async (data: PlaceOrderInput): Promise<Order> => {
    const res = await apiFetch<{ status: string; order: Order }>("/api/orders/open", {
      method: "POST",
      body: JSON.stringify(data),
    });
    return res.order;
  },

  closePosition: async (positionId: string, quantity?: number) => {
    return apiFetch<{ success: boolean }>("/api/orders/close", {
      method: "POST",
      body: JSON.stringify({ positionId, quantity }),
    });
  },

  closeAllPositions: async (accountId: string) => {
    return apiFetch<{ success: boolean }>("/api/orders/close-all", {
      method: "POST",
      body: JSON.stringify({ accountId }),
    });
  },

  modifyPosition: async (
    positionId: string,
    mods: { takeProfit?: number | null; stopLoss?: number | null },
  ): Promise<Position> => {
    const res = await apiFetch<{ status: string; position: Position }>(
      `/api/orders/position/${encodeURIComponent(positionId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(mods),
      },
    );
    return res.position;
  },

  cancelOrder: async (orderId: string) => {
    return apiFetch<{ success: boolean }>(`/api/orders/${encodeURIComponent(orderId)}`, {
      method: "DELETE",
    });
  },

  getOrders: async (accountId?: string, _status?: string): Promise<Order[]> => {
    try {
      const qs = accountId ? `?accountId=${encodeURIComponent(accountId)}` : "";
      return await apiFetch<Order[]>(`/api/orders${qs}`);
    } catch {
      return [];
    }
  },

  getPositions: async (accountId?: string): Promise<Position[]> => {
    try {
      const qs = accountId ? `?accountId=${encodeURIComponent(accountId)}` : "";
      return await apiFetch<Position[]>(`/api/orders/positions${qs}`);
    } catch {
      return [];
    }
  },

  getOpenPositionCount: async (): Promise<number> => {
    const positions = await teletradeApi.getPositions();
    return positions.length;
  },

  getClosedPositions: async (accountId?: string, _page?: number) => {
    try {
      const qs = accountId ? `?accountId=${encodeURIComponent(accountId)}` : "";
      return await apiFetch<any>(`/api/orders/history${qs}`);
    } catch {
      return { data: [], total: 0, page: 1, pageSize: 200, totalPages: 0 };
    }
  },

  getFills: (_accountId?: string, _page?: number) =>
    Promise.resolve({ data: [], total: 0, page: 1, pageSize: 50, totalPages: 0 }),
  getClosedPositionsSummary: (_accountId?: string, _from?: string, _to?: string) =>
    Promise.resolve({ pnl: 0, commission: 0, swap: 0, tradeCount: 0 }),
  getFillQuality: (_accountId?: string) =>
    Promise.resolve({ avgScore: null, count: 0, entries: [] }),

  // ── Challenge Tiers & NOWPayments ──
  getChallengeTiers: async () => {
    return apiFetch<{ status: string; env: string; tiers: ChallengeTier[] }>("/api/payments/tiers");
  },

  createChallengeInvoice: async (tierId: string) => {
    return apiFetch<{
      status: string;
      paymentId: string;
      orderId: string;
      invoice_url: string;
      env: string;
    }>("/api/payments/create-invoice", {
      method: "POST",
      body: JSON.stringify({ tierId }),
    });
  },

  getMyPayments: async () => {
    return apiFetch<{ status: string; payments: any[] }>("/api/payments/my");
  },

  // ── Payout Requests (Unlocked only when account.status === 'PASSED') ──
  getMyPayouts: async () => {
    return apiFetch<{ status: string; payouts: PayoutRequestRecord[] }>("/api/payouts");
  },

  requestPayout: async (input: { accountId: string; walletAddress: string; network: string }) => {
    return apiFetch<{ status: string; message: string; payout: PayoutRequestRecord }>(
      "/api/payouts/request",
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  // ── Auth stubs kept for compatibility with existing store hooks ──
  demoLogin: () => Promise.resolve({ accessToken: "", refreshToken: "", user: null as any }),
  login: (_email?: string, _password?: string) =>
    Promise.resolve({ accessToken: "", refreshToken: "", user: null as any }),
  register: (_data?: any) =>
    Promise.resolve({ accessToken: "", refreshToken: "", user: null as any }),
  completeMfaLogin: (_mfaToken?: string, _code?: string) =>
    Promise.resolve({ accessToken: "", refreshToken: "", user: null as any }),
  refreshToken: (_rt?: string) =>
    Promise.resolve({ accessToken: "", refreshToken: "", user: null as any }),
  logout: (_rt?: string) => Promise.resolve({ success: true }),
  getMyProfile: () => Promise.resolve(null),
  getMe: () => Promise.resolve(null),

  // ── Journal & UI stubs ──
  getJournalEntries: (_accountId?: string, _params?: any) =>
    Promise.resolve({ entries: [], total: 0, page: 1, limit: 50, totalPages: 0 }),
  createJournalEntry: (_data?: any) => Promise.resolve(null),
  updateJournalEntry: (_id?: string, _data?: any) => Promise.resolve(null),
  deleteJournalEntry: (_id?: string) => Promise.resolve({ success: true }),
  chartDrawings,
  savePreferences: (_prefs?: any) => Promise.resolve({ success: true }),
  getFeatureFlags: () => Promise.resolve({}),
  isAiTraderEnabled: () => Promise.resolve({ enabled: false }),
  getAnnouncements: (_page?: number) => Promise.resolve([] as any[]),
  getAnnouncementsUnreadCount: () => Promise.resolve(0),
  replayGetSession: (_accountId?: string, _date?: string) => Promise.resolve(null as any),
  replayListSessions: (_accountId?: string) => Promise.resolve([] as any[]),
};

const benign = () => Promise.resolve(null);

export const api = new Proxy(teletradeApi as Record<string, unknown>, {
  get(target, prop: string) {
    if (prop in target) return target[prop];
    return benign;
  },
}) as typeof teletradeApi & { [key: string]: any };
