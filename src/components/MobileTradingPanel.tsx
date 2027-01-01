/**
 * TeleTrade Mobile Trading Bottom Sheet
 * Telegram-native dark theme, Arabic RTL, pill segmented controls, and haptics.
 */
import { useState } from "react";
import { TrendingDown, TrendingUp, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { hapticImpact } from "../lib/telegram.ts";

interface MobilePosition {
  id: string;
  symbol?: string;
  symbolName?: string;
  side?: "LONG" | "SHORT" | "BUY" | "SELL";
  pnl?: number;
  unrealizedPnl?: number;
  quantity?: number;
  entryPrice?: number;
  [key: string]: unknown;
}

interface MobileTradingPanelProps {
  symbol: string;
  bid?: number;
  ask?: number;
  spread?: number;
  accountBalance?: number;
  onPlaceOrder: (order: {
    side: "BUY" | "SELL";
    quantity: number;
    type: "MARKET" | "LIMIT" | "STOP";
    price?: number;
    stopPrice?: number;
    stopLoss?: number;
    takeProfit?: number;
    symbol: string;
    accountId?: string;
  }) => void;
  positions: MobilePosition[];
  onClosePosition?: (positionId: string) => void;
  onCloseAllPositions?: () => void;
  closingPositionId?: string | null;
  closingAll?: boolean;
  onOpenDeposit?: () => void;
}

const LOT_PRESETS = [0.01, 0.05, 0.1, 0.25, 0.5, 1.0];

export function MobileTradingPanel({
  symbol,
  bid = 0,
  ask = 0,
  accountBalance = 0,
  onPlaceOrder,
  positions,
  onClosePosition,
  onOpenDeposit,
}: MobileTradingPanelProps) {
  const [activeTab, setActiveTab] = useState<"order" | "positions">("order");
  const [orderType, setOrderType] = useState<"MARKET" | "LIMIT" | "STOP">("MARKET");
  const [quantity, setQuantity] = useState(0.1);
  const [limitPrice, setLimitPrice] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");

  const digits = symbol.includes("JPY") ? 3 : symbol.startsWith("XAU") || symbol.startsWith("BTC") || symbol.startsWith("ETH") ? 2 : 5;
  const totalPnl = positions.reduce((sum, p) => sum + (p.pnl ?? p.unrealizedPnl ?? 0), 0);

  const handleOrder = (side: "BUY" | "SELL") => {
    hapticImpact("medium");
    onPlaceOrder({
      side,
      quantity,
      type: orderType,
      symbol,
      price: orderType === "LIMIT" && limitPrice ? Number(limitPrice) : undefined,
      stopPrice: orderType === "STOP" && limitPrice ? Number(limitPrice) : undefined,
      stopLoss: stopLoss ? Number(stopLoss) : undefined,
      takeProfit: takeProfit ? Number(takeProfit) : undefined,
    });
  };

  return (
    <div className="md:hidden flex flex-col bg-[#17212B] text-white px-4 pb-5 space-y-3">
      {/* Segmented Tabs */}
      <div className="grid grid-cols-2 gap-1 rounded-full bg-[#0E1621] p-1 border border-[#232E3C]">
        <button
          onClick={() => setActiveTab("order")}
          className={cn(
            "py-2 rounded-full text-xs font-bold transition-all",
            activeTab === "order" ? "bg-[#2AABEE] text-white" : "text-[#7F91A4]",
          )}
        >
          تنفيذ أمر ({symbol})
        </button>
        <button
          onClick={() => setActiveTab("positions")}
          className={cn(
            "py-2 rounded-full text-xs font-bold transition-all",
            activeTab === "positions" ? "bg-[#2AABEE] text-white" : "text-[#7F91A4]",
          )}
        >
          الصفقات ({positions.length})
        </button>
      </div>

      {activeTab === "order" ? (
        <div className="space-y-3">
          {/* Order Type Pill */}
          <div className="grid grid-cols-3 gap-1 rounded-full bg-[#0E1621] p-1 border border-[#232E3C]">
            {(
              [
                { key: "MARKET", label: "سوق" },
                { key: "LIMIT", label: "حد" },
                { key: "STOP", label: "إيقاف" },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                onClick={() => setOrderType(t.key)}
                className={cn(
                  "py-2 rounded-full text-xs font-bold transition-all",
                  orderType === t.key ? "bg-[#2AABEE] text-white" : "text-[#7F91A4]",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {orderType !== "MARKET" && (
            <input
              type="number"
              step="any"
              value={limitPrice}
              onChange={(e) => setLimitPrice(e.target.value)}
              placeholder={orderType === "LIMIT" ? "سعر الحد (Limit)" : "سعر الإيقاف (Stop)"}
              className="w-full rounded-2xl bg-[#0E1621] border border-[#232E3C] px-4 py-3 text-sm font-mono text-center text-white ltr-nums"
            />
          )}

          {/* Lot Presets */}
          <div className="grid grid-cols-6 gap-1.5">
            {LOT_PRESETS.map((lot) => (
              <button
                key={lot}
                onClick={() => setQuantity(lot)}
                className={cn(
                  "py-2 rounded-xl text-xs font-mono font-bold border transition-all ltr-nums",
                  quantity === lot
                    ? "bg-[#2AABEE]/20 border-[#2AABEE] text-[#2AABEE]"
                    : "bg-[#0E1621] border-[#232E3C] text-[#C7D3DF]",
                )}
              >
                {lot}
              </button>
            ))}
          </div>

          {/* SL / TP */}
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              step="any"
              value={takeProfit}
              onChange={(e) => setTakeProfit(e.target.value)}
              placeholder="جني الأرباح (TP)"
              className="w-full rounded-2xl bg-[#0E1621] border border-[#232E3C] px-3 py-2.5 text-xs font-mono text-center text-[#31B545] ltr-nums"
            />
            <input
              type="number"
              step="any"
              value={stopLoss}
              onChange={(e) => setStopLoss(e.target.value)}
              placeholder="وقف الخسارة (SL)"
              className="w-full rounded-2xl bg-[#0E1621] border border-[#232E3C] px-3 py-2.5 text-xs font-mono text-center text-[#E53935] ltr-nums"
            />
          </div>

          {/* Buy / Sell CTA */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              onClick={() => handleOrder("BUY")}
              className="flex flex-col items-center justify-center rounded-2xl bg-[#31B545] active:scale-95 py-3.5 text-white font-extrabold shadow-lg shadow-[#31B545]/25 transition-all"
            >
              <span className="flex items-center gap-1 text-sm">
                <TrendingUp className="h-4 w-4" /> شراء
              </span>
              <span className="text-xs font-mono opacity-90 ltr-nums">{ask.toFixed(digits)}</span>
            </button>
            <button
              onClick={() => handleOrder("SELL")}
              className="flex flex-col items-center justify-center rounded-2xl bg-[#E53935] active:scale-95 py-3.5 text-white font-extrabold shadow-lg shadow-[#E53935]/25 transition-all"
            >
              <span className="flex items-center gap-1 text-sm">
                <TrendingDown className="h-4 w-4" /> بيع
              </span>
              <span className="text-xs font-mono opacity-90 ltr-nums">{bid.toFixed(digits)}</span>
            </button>
          </div>

          {/* Balance & Tiers shortcut */}
          <div className="flex items-center justify-between pt-2 border-t border-[#232E3C] text-xs">
            <span className="text-[#7F91A4]">
              الرصيد: <strong className="text-white font-mono ltr-nums">${accountBalance.toFixed(2)}</strong>
            </span>
            {onOpenDeposit && (
              <button
                onClick={onOpenDeposit}
                className="flex items-center gap-1 rounded-full bg-[#2AABEE]/15 border border-[#2AABEE]/40 px-3 py-1 text-[11px] font-bold text-[#2AABEE]"
              >
                <Zap className="h-3 w-3" />
                باقات التحدي
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2 max-h-[45vh] overflow-y-auto">
          {positions.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#7F91A4]">لا توجد صفقات مفتوحة</div>
          ) : (
            <>
              <div className="flex justify-between rounded-2xl bg-[#0E1621] border border-[#232E3C] px-3.5 py-2 text-xs">
                <span className="text-[#7F91A4]">الربح/الخسارة العائم</span>
                <span className={cn("font-mono font-bold ltr-nums", totalPnl >= 0 ? "text-[#31B545]" : "text-[#E53935]")}>
                  {totalPnl >= 0 ? "+" : ""}${totalPnl.toFixed(2)}
                </span>
              </div>
              {positions.map((pos) => {
                const pnl = pos.pnl ?? pos.unrealizedPnl ?? 0;
                const isBuy = pos.side === "LONG" || pos.side === "BUY";
                return (
                  <div
                    key={pos.id}
                    className="flex items-center justify-between rounded-2xl bg-[#0E1621] border border-[#232E3C] p-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className={cn("font-bold", isBuy ? "text-[#31B545]" : "text-[#E53935]")}>
                          {isBuy ? "شراء" : "بيع"}
                        </span>
                        <span className="font-mono font-bold text-white ltr-nums">
                          {pos.symbolName || pos.symbol}
                        </span>
                        <span className="text-[#7F91A4] font-mono ltr-nums">{pos.quantity}</span>
                      </div>
                      <div className="text-[10px] text-[#7F91A4] font-mono ltr-nums">
                        دخول: {pos.entryPrice?.toFixed(digits)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={cn("font-mono font-bold ltr-nums", pnl >= 0 ? "text-[#31B545]" : "text-[#E53935]")}>
                        {pnl >= 0 ? "+" : ""}${pnl.toFixed(2)}
                      </span>
                      {onClosePosition && (
                        <button
                          onClick={() => onClosePosition(pos.id)}
                          className="rounded-xl bg-[#232E3C] px-2.5 py-1 text-[10px] font-bold text-white"
                        >
                          إغلاق
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
