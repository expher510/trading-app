import type { Server as HttpServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { priceFeed, type MarketTick } from "../services/priceFeed.js";
import { resolveAuthFromCredentials } from "../middleware/auth.js";

interface ClientSocket extends WebSocket {
  userId?: string;
  isAlive?: boolean;
}

const allClients = new Set<ClientSocket>();
const userClients = new Map<string, Set<ClientSocket>>();

function registerUserSocket(ws: ClientSocket, userId: string): void {
  if (ws.userId && ws.userId !== userId) {
    unregisterUserSocket(ws);
  }
  ws.userId = userId;
  let set = userClients.get(userId);
  if (!set) {
    set = new Set();
    userClients.set(userId, set);
  }
  set.add(ws);
}

function unregisterUserSocket(ws: ClientSocket): void {
  if (!ws.userId) return;
  const set = userClients.get(ws.userId);
  if (set) {
    set.delete(ws);
    if (set.size === 0) userClients.delete(ws.userId);
  }
}

function safeSend(ws: ClientSocket, payload: string): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(payload);
    } catch {
      // Ignore send errors on closing sockets
    }
  }
}

export function broadcastAll(channel: string, event: Record<string, unknown>): void {
  if (allClients.size === 0) return;
  const msg = JSON.stringify({ channel, event });
  for (const ws of allClients) {
    safeSend(ws, msg);
  }
}

export function broadcastToUser(
  userId: string,
  channel: string,
  event: Record<string, unknown>,
): void {
  const set = userClients.get(userId);
  if (!set || set.size === 0) return;
  const msg = JSON.stringify({ channel, event });
  for (const ws of set) {
    safeSend(ws, msg);
  }
}

let wss: WebSocketServer | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let ticksHandler: ((ticks: Record<string, MarketTick>) => void) | null = null;

export function initWebSocketHub(server: HttpServer): WebSocketServer {
  if (wss) return wss;

  wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", async (rawWs, req) => {
    const ws = rawWs as ClientSocket;
    ws.isAlive = true;
    allClients.add(ws);

    ws.on("pong", () => {
      ws.isAlive = true;
    });

    // Optional query string auth
    try {
      const url = new URL(req.url || "/ws", "http://localhost");
      const token = url.searchParams.get("token") || undefined;
      const initData = url.searchParams.get("initData") || undefined;
      if (token || initData) {
        const user = await resolveAuthFromCredentials({ bearerToken: token, initData });
        if (user) {
          registerUserSocket(ws, user.id);
          safeSend(ws, JSON.stringify({ channel: "system", event: { eventType: "Authenticated", userId: user.id } }));
        }
      }
    } catch {
      // Non-fatal; client can still receive public ticks or send auth frame
    }

    // Send latest snapshot immediately
    const snapshot = priceFeed.getAllTicks();
    for (const tick of Object.values(snapshot)) {
      safeSend(
        ws,
        JSON.stringify({
          channel: "market-data",
          event: {
            eventType: "MarketTick",
            symbol: tick.symbol,
            bid: tick.bid,
            ask: tick.ask,
            occurredAt: tick.timestamp,
          },
        }),
      );
    }

    ws.on("message", async (raw) => {
      try {
        const data = JSON.parse(String(raw));
        if (data?.type === "auth") {
          const user = await resolveAuthFromCredentials({
            bearerToken: typeof data.token === "string" ? data.token : undefined,
            initData: typeof data.initData === "string" ? data.initData : undefined,
          });
          if (user) {
            registerUserSocket(ws, user.id);
            safeSend(
              ws,
              JSON.stringify({
                channel: "system",
                event: { eventType: "Authenticated", userId: user.id },
              }),
            );
          } else {
            safeSend(
              ws,
              JSON.stringify({
                channel: "system",
                event: { eventType: "AuthError", message: "Invalid credentials" },
              }),
            );
          }
        } else if (data?.type === "ping") {
          safeSend(ws, JSON.stringify({ channel: "system", event: { eventType: "Pong" } }));
        }
      } catch {
        // Ignore malformed frames
      }
    });

    ws.on("close", () => {
      unregisterUserSocket(ws);
      allClients.delete(ws);
    });

    ws.on("error", () => {
      unregisterUserSocket(ws);
      allClients.delete(ws);
    });
  });

  ticksHandler = (ticks) => {
    for (const tick of Object.values(ticks)) {
      broadcastAll("market-data", {
        eventType: "MarketTick",
        symbol: tick.symbol,
        bid: tick.bid,
        ask: tick.ask,
        occurredAt: tick.timestamp,
      });
    }
  };
  priceFeed.on("ticks", ticksHandler);

  heartbeatTimer = setInterval(() => {
    for (const ws of allClients) {
      if (ws.isAlive === false) {
        unregisterUserSocket(ws);
        allClients.delete(ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30_000);

  console.log("[WS Hub] WebSocket server attached at /ws");
  return wss;
}

export function closeWebSocketHub(): void {
  if (ticksHandler) {
    priceFeed.off("ticks", ticksHandler);
    ticksHandler = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (wss) {
    wss.close();
    wss = null;
  }
  allClients.clear();
  userClients.clear();
}
