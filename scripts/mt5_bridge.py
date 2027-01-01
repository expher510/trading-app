"""
TeleTrade — Standalone MetaTrader 5 Market Data HTTP Bridge
Exposes live ticks and historical candles on port 8008 for the TeleTrade backend.
Configure credentials via environment variables (MT5_PATH, MT5_LOGIN, MT5_PASSWORD, MT5_SERVER).
"""

import os
import sys
import json
import time
import logging
import socket
import urllib.parse
from http.server import HTTPServer, BaseHTTPRequestHandler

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

MT5_PATH = os.environ.get("MT5_PATH", r"C:\Program Files\MetaTrader 5\terminal64.exe")
MT5_LOGIN = int(os.environ.get("MT5_LOGIN", "0") or "0")
MT5_PASSWORD = os.environ.get("MT5_PASSWORD", "")
MT5_SERVER = os.environ.get("MT5_SERVER", "")
BRIDGE_PORT = int(os.environ.get("MT5_BRIDGE_PORT", "8008"))

TRACKED_SYMBOLS = [
    "XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "AUDUSD",
    "USDCAD", "USDCHF", "EURJPY", "GBPJPY", "CADJPY",
]


def clean_symbol(symbol: str) -> str:
    if not symbol:
        return ""
    return symbol.split(".")[0].upper()


def resolve_broker_symbol(sym: str) -> str:
    sym = (sym or "").upper()
    if mt5 is None:
        return sym
    for candidate in (sym, f"{sym}.r", f"{sym}.pro"):
        if mt5.symbol_info(candidate):
            return candidate
    return sym


def ensure_mt5_connected():
    if mt5 is None:
        logger.error("MetaTrader5 package is not installed.")
        return None
    try:
        acc = mt5.account_info()
        term = mt5.terminal_info()
        if acc and term and term.connected:
            return acc
    except Exception:
        pass

    init_kwargs = {"path": MT5_PATH, "timeout": 60000}
    if MT5_LOGIN and MT5_PASSWORD and MT5_SERVER:
        init_kwargs.update({"login": MT5_LOGIN, "password": MT5_PASSWORD, "server": MT5_SERVER})

    for attempt in range(1, 10):
        try:
            if mt5.initialize(**init_kwargs):
                acc = mt5.account_info()
                term = mt5.terminal_info()
                if acc and term and term.connected:
                    logger.info(f"Connected to MT5 ({acc.server})")
                    return acc
        except Exception as exc:
            logger.warning(f"MT5 connect attempt {attempt} failed: {exc}")
        time.sleep(3)
    return None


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


class MT5MarketHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send_json(self, code: int, payload):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(json.dumps(payload).encode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)

        if parsed.path == "/health":
            self._send_json(200, {"status": "ok", "service": "TeleTrade MT5 Market Data Bridge"})
            return

        if parsed.path == "/symbols":
            symbols = []
            if mt5 is not None:
                for s in (mt5.symbols_get() or []):
                    symbols.append({
                        "name": clean_symbol(s.name),
                        "rawName": s.name,
                        "digits": s.digits,
                        "point": s.point,
                        "spread": s.spread,
                    })
            self._send_json(200, symbols)
            return

        if parsed.path == "/ticks":
            ticks = {}
            if mt5 is not None:
                for sym in TRACKED_SYMBOLS:
                    broker_sym = resolve_broker_symbol(sym)
                    mt5.symbol_select(broker_sym, True)
                    t = mt5.symbol_info_tick(broker_sym)
                    if t:
                        ticks[sym] = {
                            "symbol": sym,
                            "bid": float(t.bid),
                            "ask": float(t.ask),
                            "time": int(t.time),
                            "spread": round(float(t.ask - t.bid), 5),
                        }
            self._send_json(200, ticks)
            return

        if parsed.path == "/candles":
            sym = params.get("symbol", ["XAUUSD"])[0].upper()
            tf_str = params.get("tf", ["15m"])[0].lower()
            count = int(params.get("count", [200])[0])
            tf_const = TF_MAP.get(tf_str, getattr(mt5, "TIMEFRAME_M15", 15))
            broker_sym = resolve_broker_symbol(sym)

            candles = []
            if mt5 is not None:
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

        self.send_response(404)
        self.end_headers()


if __name__ == "__main__":
    ensure_mt5_connected()
    server = HTTPServer(("0.0.0.0", BRIDGE_PORT), MT5MarketHandler)
    logger.info(f"TeleTrade MT5 Market Data Bridge listening on 0.0.0.0:{BRIDGE_PORT}")
    server.serve_forever()
