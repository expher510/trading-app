import { Router, type Request, type Response } from "express";
import { priceFeed } from "../services/priceFeed.js";

export const marketRouter = Router();

// GET /api/market-data/health
marketRouter.get("/health", (_req: Request, res: Response) => {
  res.json(priceFeed.getHealth());
});

// GET /api/market-data/symbols
marketRouter.get("/symbols", (_req: Request, res: Response) => {
  res.json(priceFeed.getSymbols());
});

// GET /api/market-data/ticks
marketRouter.get("/ticks", async (_req: Request, res: Response) => {
  const cached = priceFeed.getAllTicks();
  if (Object.keys(cached).length > 0) {
    return res.json(cached);
  }
  const ticks = await priceFeed.pollOnce();
  res.json(ticks);
});

// GET /api/market-data/ticks/:symbol
marketRouter.get("/ticks/:symbol", async (req: Request, res: Response) => {
  const symbol = String(req.params.symbol).toUpperCase();
  let tick = priceFeed.getTick(symbol);
  if (!tick) {
    await priceFeed.pollOnce();
    tick = priceFeed.getTick(symbol);
  }
  if (tick) {
    res.json(tick);
  } else {
    res.status(404).json({ error: "Symbol not found or no tick data" });
  }
});

async function handleCandlesRequest(req: Request, res: Response) {
  const symbol =
    String(req.params.symbol || req.query.symbol || "").toUpperCase();
  const timeframe = String(
    req.body?.timeframe || req.query.timeframe || req.query.tf || "15m",
  );
  const limit = parseInt(String(req.body?.limit || req.query.limit || "200"), 10);

  if (!symbol) {
    return res.status(400).json({ error: "Symbol is required" });
  }

  try {
    const candles = await priceFeed.getCandles(symbol, timeframe, limit);
    return res.json({
      candles,
      metadata: {
        historicalCoverageStart: candles[0]?.time ?? null,
        isPartial: false,
        backfillQueued: false,
      },
    });
  } catch (err: any) {
    console.error(`[Market] Error fetching candles for ${symbol}:`, err?.message || err);
    return res.status(500).json({ error: "Failed to fetch candles", message: err?.message });
  }
}

marketRouter.get("/candles/:symbol", handleCandlesRequest);
marketRouter.post("/candles/:symbol", handleCandlesRequest);
marketRouter.get("/candles", handleCandlesRequest);
marketRouter.post("/candles", handleCandlesRequest);
