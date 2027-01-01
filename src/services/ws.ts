/**
 * Real-time WebSocket client connected to the TeleTrade backend (/ws).
 * Streams live MT5/Binance MarketTicks and authenticated account/order/position events.
 */
import { getTelegramInitData } from "../lib/telegram.ts";

export type ConnectionState = "connected" | "connecting" | "reconnecting" | "disconnected";
export type WsHandler = (event: unknown) => void;

class TeleTradeWsClient {
  private socket: WebSocket | null = null;
  private _state: ConnectionState = "disconnected";
  private stateListeners = new Set<(s: ConnectionState) => void>();
  private channelHandlers = new Map<string, Set<WsHandler>>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private shouldReconnect = true;
  private currentToken: string | undefined;

  get state(): ConnectionState {
    return this._state;
  }

  private setState(next: ConnectionState): void {
    this._state = next;
    for (const cb of this.stateListeners) cb(next);
  }

  private buildWsUrl(): string {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const params = new URLSearchParams();
    const token = this.currentToken || localStorage.getItem("teletrade_token") || "";
    const initData = getTelegramInitData();
    if (token) params.set("token", token);
    if (initData) params.set("initData", initData);
    const qs = params.toString();
    return `${protocol}//${window.location.host}/ws${qs ? `?${qs}` : ""}`;
  }

  connect(token?: string): void {
    this.shouldReconnect = true;
    if (token) this.currentToken = token;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.setState(this.reconnectAttempts > 0 ? "reconnecting" : "connecting");

    try {
      const ws = new WebSocket(this.buildWsUrl());
      this.socket = ws;

      ws.onopen = () => {
        this.reconnectAttempts = 0;
        this.setState("connected");
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as { channel?: string; event?: unknown };
          if (!parsed?.channel) return;
          const handlers = this.channelHandlers.get(parsed.channel);
          if (!handlers) return;
          for (const h of handlers) h(parsed.event);
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onclose = () => {
        this.socket = null;
        if (!this.shouldReconnect) {
          this.setState("disconnected");
          return;
        }
        this.setState("reconnecting");
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        // onclose will handle reconnection
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    const delay = Math.min(1000 * Math.pow(1.5, this.reconnectAttempts), 10_000);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.shouldReconnect) this.connect();
    }, delay);
  }

  disconnect(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    this.setState("disconnected");
  }

  reauthenticate(token: string): void {
    this.currentToken = token;
    const initData = getTelegramInitData();
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(
        JSON.stringify({
          type: "auth",
          token,
          initData: initData || undefined,
        }),
      );
    } else if (this.shouldReconnect) {
      this.connect(token);
    }
  }

  subscribe(channel: string, handler: WsHandler): () => void {
    let set = this.channelHandlers.get(channel);
    if (!set) {
      set = new Set();
      this.channelHandlers.set(channel, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  subscribeAccounts(_accountIds: string[]): void {
    // Server automatically routes events to authenticated user's sockets.
  }

  setSymbolInterest(_symbols: string[]): void {
    // Server streams all tracked symbols.
  }

  onStateChange(cb: (s: ConnectionState) => void): () => void {
    this.stateListeners.add(cb);
    cb(this._state);
    return () => {
      this.stateListeners.delete(cb);
    };
  }

  emit(channel: string, event: unknown): void {
    const handlers = this.channelHandlers.get(channel);
    if (!handlers) return;
    for (const h of handlers) h(event);
  }
}

export const wsClient = new TeleTradeWsClient();
