import "dotenv/config";
import http from "node:http";
import express from "express";
import cors from "cors";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { checkDbHealth, pool } from "./db/pool.js";
import { runMigrations } from "./db/migrate.js";
import { initRedis, closeRedis } from "./services/lock.js";
import { priceFeed } from "./services/priceFeed.js";
import { initWebSocketHub, closeWebSocketHub } from "./ws/hub.js";
import { startRiskEngine, stopRiskEngine } from "./workers/riskEngine.js";
import { userRouter } from "./routes/user.js";
import { marketRouter } from "./routes/market.js";
import { ordersRouter, accountsRouter } from "./routes/orders.js";
import { paymentsRouter } from "./routes/payments.js";
import { payoutsRouter } from "./routes/payouts.js";
import { adminRouter } from "./routes/admin.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.join(__dirname, "..", "dist");

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.set("trust proxy", 1);
app.use(cors());
app.use(express.json({ limit: "2mb" }));

// Mount API Routes
app.use("/api/user", userRouter);
app.use("/api/market-data", marketRouter);
app.use("/api/market", marketRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/accounts", accountsRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/payouts", payoutsRouter);
app.use("/api/admin", adminRouter);

// Health Check
app.get("/api/health", async (_req, res) => {
  const dbOk = await checkDbHealth();
  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? "ok" : "degraded",
    service: "TeleTrade Backend",
    database: dbOk ? "connected" : "disconnected",
    feed: priceFeed.getHealth(),
    timestamp: new Date().toISOString(),
  });
});

// Production Static Assets & SPA Fallback
if (existsSync(distPath)) {
  app.use(express.static(distPath));
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api") && !req.path.startsWith("/ws")) {
      return res.sendFile(path.join(distPath, "index.html"));
    }
    next();
  });
}

const server = http.createServer(app);

async function bootstrap() {
  initRedis();

  try {
    await runMigrations();
  } catch (err: any) {
    console.error("[TeleTrade] Startup migration warning:", err?.message || err);
    if (process.env.NODE_ENV === "production") {
      throw err;
    }
  }

  priceFeed.start(1000);
  initWebSocketHub(server);
  startRiskEngine();

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`TeleTrade unified server listening on http://0.0.0.0:${PORT}`);
  });
}

async function shutdown(signal: string) {
  console.log(`[TeleTrade] Received ${signal}, shutting down gracefully...`);
  stopRiskEngine();
  priceFeed.stop();
  closeWebSocketHub();
  await closeRedis();
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

bootstrap().catch((err) => {
  console.error("[TeleTrade] Fatal bootstrap error:", err);
  process.exit(1);
});
