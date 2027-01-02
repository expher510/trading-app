"""
TeleTrade — Standalone MetaTrader 5 Authoritative Market Data HTTP Bridge
Runs under Wine Python (or native Windows Python) and exposes live Bid/Ask ticks
and historical OHLCV candles from your MetaTrader 5 terminal on port 8009.

All configuration is supplied exclusively via environment variables:
  MT5_PATH          Path to terminal64.exe
  MT5_LOGIN         Numeric account login (Investor password recommended)
  MT5_PASSWORD      Account password
  MT5_SERVER        Broker server name
  MT5_BRIDGE_PORT   Listening port (default: 8009)
  MT5_BRIDGE_TOKEN  Optional shared secret required in X-Bridge-Token header
"""

import hmac
import json
import logging
import os
import socket
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    import MetaTrader5 as mt5
except ImportError:
    mt5 = None

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

socket.setdefaulttimeout(10.0)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("teletrade_mt5_bridge")

MT5_PATH = os.environ.get("MT5_PATH", r"C:\Program Files\MetaTrader 5\terminal64.exe").replace("/", "\\")
MT5_PORTABLE = os.environ.get("MT5_PORTABLE", "true").lower() in ("1", "true", "yes")
MT5_LOGIN = int(os.environ.get("MT5_LOGIN", "0") or "0")
MT5_PASSWORD = os.environ.get("MT5_PASSWORD", "")
MT5_SERVER = os.environ.get("MT5_SERVER", "")
BRIDGE_HOST = os.environ.get("MT5_BRIDGE_HOST", "0.0.0.0")
BRIDGE_PORT = int(os.environ.get("MT5_BRIDGE_PORT", "8009"))
BRIDGE_TOKEN = os.environ.get("MT5_BRIDGE_TOKEN", "").strip()

TRACKED_SYMBOLS = [
    "XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "AUDUSD",
    "USDCAD", "USDCHF", "CADJPY",
    "BTCUSD", "ETHUSD", "SOLUSD", "BNBUSD", "XRPUSD", "ADAUSD",
]

SYMBOL_ALIASES = {
    "XAUUSD": ["XAUUSD", "XAUUSD#", "GOLD#", "GOLD", "XAUUSD.r", "XAUUSD.pro", "XAUUSDm", "XAUUSD.raw", "XAUUSD_i"],
    "BTCUSD": ["BTCUSD#", "BTCUSD", "BTCUSDT", "BTCUSDm", "BTCUSD.r", "BTCUSD.pro"],
    "ETHUSD": ["ETHUSD#", "ETHUSD", "ETHUSDT", "ETHUSDm", "ETHUSD.r", "ETHUSD.pro"],
    "SOLUSD": ["SOLUSD#", "SOLUSD", "SOLUSDT", "SOLUSDm", "SOLUSD.r"],
    "BNBUSD": ["BNBUSD#", "BNBUSD", "BNBUSDT", "BNBUSDm", "BNBUSD.r"],
    "XRPUSD": ["XRPUSD#", "XRPUSD", "XRPUSDT", "XRPUSDm", "XRPUSD.r"],
    "ADAUSD": ["ADAUSD#", "ADAUSD", "ADAUSDT", "ADAUSDm", "ADAUSD.r"],
}

COMMON_SUFFIXES = ["#", "", ".r", ".pro", "m", ".raw", "_i", ".a", ".c"]

# MetaTrader5 C-extension is NOT thread-safe: serialize all calls with this lock.
mt5_lock = threading.Lock()
resolved_cache = {}
bridge_state = {
    "connected": False,
    "server": "",
    "last_check": 0.0,
    "symbol_count": 0,
}

TF_MAP = {}
if mt5 is not None:
    TF_MAP = {
        "1m": mt5.TIMEFRAME_M1,
        "5m": mt5.TIMEFRAME_M5,
        "15m": mt5.TIMEFRAME_M15,
        "30m": mt5.TIMEFRAME_M30,
        "1h": mt5.TIMEFRAME_H1,
        "4h": mt5.TIMEFRAME_H4,
        "1d": mt5.TIMEFRAME_D1,
        "1w": mt5.TIMEFRAME_W1,
    }


def clean_symbol(symbol: str) -> str:
    if not symbol:
        return ""
    return symbol.split(".")[0].rstrip("#").upper()


def resolve_broker_symbol(sym: str) -> str:
    key = (sym or "").upper()
    if key in resolved_cache:
        return resolved_cache[key]
    if mt5 is None:
        return key

    candidates = []
    if key in SYMBOL_ALIASES:
        candidates.extend(SYMBOL_ALIASES[key])
    for suffix in COMMON_SUFFIXES:
        c = f"{key}{suffix}"
        if c not in candidates:
            candidates.append(c)

    for candidate in candidates:
        info = mt5.symbol_info(candidate)
        if info is not None:
            resolved_cache[key] = candidate
            mt5.symbol_select(candidate, True)
            return candidate

    return key


def is_mt5_connected_locked() -> bool:
    if mt5 is None:
        return False
    try:
        term = mt5.terminal_info()
        acc = mt5.account_info()
        return bool(term and term.connected and acc)
    except Exception:
        return False


def connect_mt5_locked() -> bool:
    if mt5 is None:
        logger.error("MetaTrader5 Python package is not installed.")
        bridge_state["connected"] = False
        return False

    if is_mt5_connected_locked():
        acc = mt5.account_info()
        bridge_state["connected"] = True
        bridge_state["server"] = str(getattr(acc, "server", "") or "")
        bridge_state["last_check"] = time.time()
        return True

    if not (MT5_LOGIN and MT5_PASSWORD and MT5_SERVER):
        logger.warning("MT5_LOGIN / MT5_PASSWORD / MT5_SERVER are not fully configured.")
        bridge_state["connected"] = False
        return False

    logger.info(f"Initializing MT5 connection to server '{MT5_SERVER}'...")
    try:
        mt5.shutdown()
    except Exception:
        pass

    try:
        ok = mt5.initialize(
            path=MT5_PATH,
            login=MT5_LOGIN,
            password=MT5_PASSWORD,
            server=MT5_SERVER,
            portable=MT5_PORTABLE,
            timeout=60000,
        )
        if ok and is_mt5_connected_locked():
            acc = mt5.account_info()
            resolved_cache.clear()
            # Pre-select tracked symbols in Market Watch
            available = 0
            for sym in TRACKED_SYMBOLS:
                broker_sym = resolve_broker_symbol(sym)
                if mt5.symbol_info(broker_sym) is not None:
                    available += 1
            bridge_state["connected"] = True
            bridge_state["server"] = str(getattr(acc, "server", "") or "")
            bridge_state["symbol_count"] = available
            bridge_state["last_check"] = time.time()
            logger.info(f"Connected to MT5 ({bridge_state['server']}) — {available} tracked symbols ready.")
            return True
        logger.warning(f"MT5 initialize failed: {mt5.last_error()}")
    except Exception as exc:
        logger.warning(f"MT5 initialize exception: {exc}")

    bridge_state["connected"] = False
    bridge_state["last_check"] = time.time()
    return False


def watchdog_loop():
    while True:
        try:
            with mt5_lock:
                connect_mt5_locked()
        except Exception as exc:
            logger.warning(f"Watchdog error: {exc}")
        time.sleep(10)


class MT5MarketHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send_json(self, code: int, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def _is_authorized(self) -> bool:
        if not BRIDGE_TOKEN:
            return True
        supplied = (self.headers.get("X-Bridge-Token") or "").strip()
        if not supplied:
            return False
        return hmac.compare_digest(supplied, BRIDGE_TOKEN)

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Bridge-Token")
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)

        if parsed.path == "/health":
            self._send_json(
                200,
                {
                    "status": "ok" if bridge_state["connected"] else "disconnected",
                    "connected": bridge_state["connected"],
                    "server": bridge_state["server"],
                    "symbolCount": bridge_state["symbol_count"],
                    "authRequired": bool(BRIDGE_TOKEN),
                    "service": "TeleTrade MT5 Market Data Bridge",
                },
            )
            return

        if not self._is_authorized():
            self._send_json(401, {"error": "Unauthorized bridge token"})
            return

        if parsed.path == "/symbols":
            symbols = []
            with mt5_lock:
                if is_mt5_connected_locked():
                    for s in (mt5.symbols_get() or []):
                        symbols.append({
                            "name": clean_symbol(s.name),
                            "rawName": s.name,
                            "digits": int(s.digits),
                            "point": float(s.point),
                            "spread": int(s.spread),
                        })
            self._send_json(200, symbols)
            return

        if parsed.path == "/ticks":
            ticks = {}
            with mt5_lock:
                if not is_mt5_connected_locked():
                    self._send_json(503, {"error": "MT5 terminal disconnected"})
                    return
                for sym in TRACKED_SYMBOLS:
                    broker_sym = resolve_broker_symbol(sym)
                    t = mt5.symbol_info_tick(broker_sym)
                    if t and t.bid > 0 and t.ask > 0:
                        ticks[sym] = {
                            "symbol": sym,
                            "brokerSymbol": broker_sym,
                            "bid": float(t.bid),
                            "ask": float(t.ask),
                            "time": int(t.time),
                            "spread": round(float(t.ask - t.bid), 6),
                            "source": "MT5 Live",
                        }
                bridge_state["symbol_count"] = len(ticks)
            self._send_json(200, ticks)
            return

        if parsed.path == "/candles":
            sym = params.get("symbol", ["XAUUSD"])[0].upper()
            tf_str = params.get("tf", ["15m"])[0].lower()
            count = min(max(int(params.get("count", [200])[0]), 10), 1000)

            candles = []
            with mt5_lock:
                if not is_mt5_connected_locked():
                    self._send_json(503, {"error": "MT5 terminal disconnected"})
                    return
                tf_const = TF_MAP.get(tf_str, getattr(mt5, "TIMEFRAME_M15", 15))
                broker_sym = resolve_broker_symbol(sym)
                mt5.symbol_select(broker_sym, True)
                rates = mt5.copy_rates_from_pos(broker_sym, tf_const, 0, count)
                if rates is not None and len(rates) > 0:
                    for r in rates:
                        candles.append({
                            "time": int(r[0]),
                            "open": float(r[1]),
                            "high": float(r[2]),
                            "low": float(r[3]),
                            "close": float(r[4]),
                            "volume": float(r[5]),
                        })
            self._send_json(200, candles)
            return

        self._send_json(404, {"error": "Not found"})


if __name__ == "__main__":
    with mt5_lock:
        connect_mt5_locked()

    watchdog = threading.Thread(target=watchdog_loop, daemon=True)
    watchdog.start()

    server = ThreadingHTTPServer((BRIDGE_HOST, BRIDGE_PORT), MT5MarketHandler)
    logger.info(
        f"TeleTrade MT5 Market Data Bridge listening on http://{BRIDGE_HOST}:{BRIDGE_PORT} "
        f"(auth={'enabled' if BRIDGE_TOKEN else 'disabled'})"
    )
    server.serve_forever()
