import { useState } from "react";
import {
  Minus,
  Plus,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Zap,
  Volume2,
  VolumeX,
} from "lucide-react";
import { usePlaceOrder } from "../../services/queries.ts";
import { readTraderPrefs } from "../../hooks/useTraderPreferences.ts";
import { DisconnectedTradingBanner } from "../../components/ConnectionIndicator.tsx";
import type { PlaceOrderInput } from "../../services/schemas.ts";
import { toast } from "../../services/toast.ts";
import { hapticImpact, hapticNotification } from "../../lib/telegram.ts";
import { formatCurrency, formatNumber, cn } from "../../lib/utils.ts";

type ConfirmableOrder = PlaceOrderInput & { _submit: () => Promise<unknown> };

export interface OrderPanelProps {
  symbol: string;
  symbolInfo?: {
    name?: string;
    description?: string;
    pipSize?: number;
    pricescale?: number;
    contractSize?: number;
    marginPercent?: number;
    commission?: number;
    maxLeverage?: number;
    [k: string]: unknown;
  };
  tick?: { bid: number; ask: number; timestamp: number };
  accountId: string | null;
  oneClick?: boolean;
  onToggleOneClick?: () => void;
  onConfirmOrder?: (order: ConfirmableOrder) => void;
  accountBalance?: number;
  isFeedConnected?: boolean;
  soundMuted?: boolean;
  onToggleMute?: () => void;
  onOrderSuccess?: () => void;
}

const ORDER_TYPES: Array<{ key: "MARKET" | "LIMIT" | "STOP"; label: string }> = [
  { key: "MARKET", label: "سوق" },
  { key: "LIMIT", label: "حد" },
  { key: "STOP", label: "إيقاف" },
];

export function OrderPanel({
  symbol,
  symbolInfo,
  tick,
  accountId,
  oneClick,
  onToggleOneClick,
  onConfirmOrder,
  accountBalance,
  isFeedConnected = true,
  soundMuted,
  onToggleMute,
  onOrderSuccess,
}: OrderPanelProps) {
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [orderType, setOrderType] = useState<"MARKET" | "LIMIT" | "STOP">("MARKET");
  const [quantity, setQuantity] = useState(() => {
    const prefs = readTraderPrefs();
    const raw = prefs.defaultQty;
    if (raw) {
      const n = parseFloat(raw);
      if (Number.isFinite(n) && n > 0) return String(Math.round(n * 100) / 100);
    }
    return "0.10";
  });
  const [price, setPrice] = useState("");
  const [stopPrice, setStopPrice] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [stopLoss, setStopLoss] = useState("");

  const placeOrder = usePlaceOrder();

  const handleSubmit = () => {
    hapticImpact("medium");

    if (!isFeedConnected) {
      hapticNotification("error");
      toast.warning("انقطع الاتصال", "لا يمكن تنفيذ الأوامر أثناء انقطاع تغذية الأسعار.");
      return;
    }
    if (!accountId) {
      hapticNotification("error");
      toast.warning("لا يوجد حساب تحدي نشط", "اختر إحدى باقات التحدي للبدء في التداول.");
      return;
    }
    const qty = parseFloat(quantity);
    if (isNaN(qty) || qty <= 0 || qty > 1000) {
      hapticNotification("error");
      toast.warning("حجم غير صالح", "يجب أن يكون حجم اللوت بين 0.01 و 1000.");
      return;
    }
    if (orderType === "LIMIT" && (!price || isNaN(parseFloat(price)) || parseFloat(price) <= 0)) {
      hapticNotification("error");
      toast.warning("سعر مفقود", "أوامر الحد تتطلب تحديد سعر تنفيذ.");
      return;
    }
    if (
      orderType === "STOP" &&
      (!stopPrice || isNaN(parseFloat(stopPrice)) || parseFloat(stopPrice) <= 0)
    ) {
      hapticNotification("error");
      toast.warning("سعر إيقاف مفقود", "أوامر الإيقاف تتطلب تحديد سعر تفعيل.");
      return;
    }

    const input: PlaceOrderInput = {
      accountId,
      symbol,
      side,
      type: orderType,
      quantity: qty,
    };

    if (orderType === "LIMIT" && price) input.price = parseFloat(price);
    if (orderType === "STOP" && stopPrice) input.stopPrice = parseFloat(stopPrice);
    if (takeProfit) input.takeProfit = parseFloat(takeProfit) || undefined;
    if (stopLoss) input.stopLoss = parseFloat(stopLoss) || undefined;

    const doSubmit = () =>
      placeOrder.mutateAsync(input, {
        onSuccess: () => {
          hapticNotification("success");
          toast.success(
            "تم تنفيذ الأمر",
            `${side === "BUY" ? "شراء" : "بيع"} ${qty} ${symbol}`,
          );
          onOrderSuccess?.();
        },
        onError: (err: unknown) => {
          hapticNotification("error");
          const e = err as { error?: { code?: string; message?: string }; message?: string };
          const msg = e?.error?.message || e?.message || "تعذر تنفيذ الأمر.";
          toast.error("فشل الأمر", msg);
        },
      });

    if (oneClick && orderType === "MARKET") {
      doSubmit().catch(() => {});
      return;
    }

    if (onConfirmOrder) {
      onConfirmOrder({ ...input, _submit: doSubmit });
      return;
    }

    doSubmit();
  };

  const quickQty = [0.01, 0.05, 0.1, 0.5, 1.0];
  const digits = symbol.includes("JPY") ? 3 : symbol.startsWith("XAU") || symbol.startsWith("BTC") || symbol.startsWith("ETH") ? 2 : 5;
  const qtyVal = parseFloat(quantity) || 0;
  const contractSize = symbolInfo?.contractSize || 100000;
  const leverage = symbolInfo?.maxLeverage || 100;
  const currentExecPrice = tick ? (side === "BUY" ? tick.ask : tick.bid) : 0;
  const requiredMargin = currentExecPrice > 0 ? (qtyVal * contractSize * currentExecPrice) / leverage : 0;
  const estCommission = (symbolInfo?.commission ?? 0) * qtyVal;

  return (
    <div className="flex flex-col h-full bg-[#17212B]" data-testid="order-form">
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#232E3C]">
        <div>
          <h3 className="text-xs font-extrabold text-white">أمر جديد</h3>
          <span className="text-[11px] font-mono text-[#2AABEE] ltr-nums">{symbol}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={onToggleMute}
            className={cn(
              "p-1.5 rounded-xl border transition-colors",
              !soundMuted
                ? "bg-[#2AABEE]/15 text-[#2AABEE] border-[#2AABEE]/30"
                : "text-[#7F91A4] border-[#232E3C] hover:text-white",
            )}
            title={soundMuted ? "تشغيل الصوت" : "كتم الصوت"}
          >
            {soundMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={onToggleOneClick}
            className={cn(
              "flex items-center gap-1 px-2 py-1 rounded-xl text-[10px] font-bold border transition-colors",
              oneClick
                ? "bg-[#31B545]/15 text-[#31B545] border-[#31B545]/30"
                : "text-[#7F91A4] border-[#232E3C] hover:text-white",
            )}
            title="تنفيذ سريع بنقرة واحدة"
          >
            <Zap className="h-3 w-3" />
            سريع
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {/* Buy / Sell Segmented Pills */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              hapticImpact("light");
              setSide("BUY");
            }}
            className={cn(
              "flex flex-col items-center justify-center rounded-2xl py-2.5 border transition-all active:scale-95",
              side === "BUY"
                ? "bg-[#31B545] border-[#31B545] text-white shadow-md shadow-[#31B545]/25"
                : "bg-[#0E1621] border-[#232E3C] text-[#31B545] hover:border-[#31B545]/50",
            )}
          >
            <div className="flex items-center gap-1 text-xs font-extrabold">
              <TrendingUp className="h-3.5 w-3.5" />
              شراء
            </div>
            <span className="text-[11px] font-mono opacity-90 ltr-nums">
              {tick ? formatNumber(tick.ask, digits) : "--"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              hapticImpact("light");
              setSide("SELL");
            }}
            className={cn(
              "flex flex-col items-center justify-center rounded-2xl py-2.5 border transition-all active:scale-95",
              side === "SELL"
                ? "bg-[#E53935] border-[#E53935] text-white shadow-md shadow-[#E53935]/25"
                : "bg-[#0E1621] border-[#232E3C] text-[#E53935] hover:border-[#E53935]/50",
            )}
          >
            <div className="flex items-center gap-1 text-xs font-extrabold">
              <TrendingDown className="h-3.5 w-3.5" />
              بيع
            </div>
            <span className="text-[11px] font-mono opacity-90 ltr-nums">
              {tick ? formatNumber(tick.bid, digits) : "--"}
            </span>
          </button>
        </div>

        {/* Order Type Pill Segmented Control */}
        <div>
          <label className="text-[11px] font-semibold text-[#7F91A4] mb-1.5 block">
            نوع الأمر
          </label>
          <div className="grid grid-cols-3 gap-1 rounded-full bg-[#0E1621] p-1 border border-[#232E3C]">
            {ORDER_TYPES.map((t) => (
              <button
                key={t.key}
                onClick={() => setOrderType(t.key)}
                className={cn(
                  "rounded-full py-1.5 text-xs font-bold transition-all",
                  t.key === orderType
                    ? "bg-[#2AABEE] text-white shadow-sm"
                    : "text-[#7F91A4] hover:text-white",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Volume (Lots) */}
        <div>
          <label className="text-[11px] font-semibold text-[#7F91A4] mb-1.5 block">
            الحجم (لوت)
          </label>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() =>
                setQuantity((v) => String(Math.max(0.01, (parseFloat(v) || 0.01) - 0.01).toFixed(2)))
              }
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0E1621] border border-[#232E3C] text-white hover:border-[#2AABEE]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <input
              type="number"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="flex-1 text-center text-sm font-mono font-bold rounded-xl bg-[#0E1621] border border-[#232E3C] text-white ltr-nums"
              step="0.01"
              min="0.01"
            />
            <button
              onClick={() =>
                setQuantity((v) => String(((parseFloat(v) || 0) + 0.01).toFixed(2)))
              }
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0E1621] border border-[#232E3C] text-white hover:border-[#2AABEE]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex gap-1 mt-2">
            {quickQty.map((q) => (
              <button
                key={q}
                onClick={() => setQuantity(String(q))}
                className={cn(
                  "flex-1 text-[10px] font-mono font-bold py-1 rounded-full border transition-all ltr-nums",
                  parseFloat(quantity) === q
                    ? "bg-[#2AABEE]/20 border-[#2AABEE] text-[#2AABEE]"
                    : "bg-[#0E1621] border-[#232E3C] text-[#7F91A4] hover:text-white",
                )}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {orderType === "LIMIT" && (
          <div>
            <label className="text-[11px] font-semibold text-[#7F91A4] mb-1 block">
              سعر الأمر المحدد (Limit)
            </label>
            <input
              type="number"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder={tick ? formatNumber(currentExecPrice, digits) : ""}
              className="w-full text-sm font-mono rounded-xl bg-[#0E1621] border border-[#232E3C] text-white ltr-nums"
              step="any"
            />
          </div>
        )}

        {orderType === "STOP" && (
          <div>
            <label className="text-[11px] font-semibold text-[#7F91A4] mb-1 block">
              سعر التفعيل (Stop)
            </label>
            <input
              type="number"
              value={stopPrice}
              onChange={(e) => setStopPrice(e.target.value)}
              placeholder={tick ? formatNumber(currentExecPrice, digits) : ""}
              className="w-full text-sm font-mono rounded-xl bg-[#0E1621] border border-[#232E3C] text-white ltr-nums"
              step="any"
            />
          </div>
        )}

        {/* TP / SL */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] font-semibold text-[#31B545] mb-1 block">
              جني الأرباح (TP)
            </label>
            <input
              type="number"
              value={takeProfit}
              onChange={(e) => setTakeProfit(e.target.value)}
              placeholder="اختياري"
              className="w-full text-xs font-mono rounded-xl bg-[#0E1621] border border-[#232E3C] text-white ltr-nums"
              step="any"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-[#E53935] mb-1 block">
              وقف الخسارة (SL)
            </label>
            <input
              type="number"
              value={stopLoss}
              onChange={(e) => setStopLoss(e.target.value)}
              placeholder="اختياري"
              className="w-full text-xs font-mono rounded-xl bg-[#0E1621] border border-[#232E3C] text-white ltr-nums"
              step="any"
            />
          </div>
        </div>

        {/* Risk Analysis */}
        {(() => {
          const slVal = parseFloat(stopLoss);
          const tpVal = parseFloat(takeProfit);
          if (!currentExecPrice || !slVal || qtyVal <= 0) return null;

          const riskDollar = Math.abs(currentExecPrice - slVal) * qtyVal * contractSize;
          const balance = accountBalance || 0;
          const riskPct = balance > 0 ? (riskDollar / balance) * 100 : 0;
          const tpDollar = tpVal ? Math.abs(tpVal - currentExecPrice) * qtyVal * contractSize : null;
          const rrRatio = tpDollar && riskDollar > 0 ? tpDollar / riskDollar : null;
          const riskColor = riskPct > 3 ? "text-[#E53935]" : riskPct > 1.5 ? "text-amber-400" : "text-[#31B545]";

          return (
            <div className="rounded-2xl bg-[#0E1621] border border-[#232E3C] p-3 text-[11px] space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <AlertTriangle className={cn("h-3.5 w-3.5", riskColor)} />
                تحليل المخاطرة
              </div>
              <div className="flex justify-between">
                <span className="text-[#7F91A4]">المخاطرة المتوقعة</span>
                <span className={cn("font-mono font-bold ltr-nums", riskColor)}>
                  {formatCurrency(riskDollar)} ({riskPct.toFixed(2)}%)
                </span>
              </div>
              {rrRatio != null && (
                <div className="flex justify-between">
                  <span className="text-[#7F91A4]">نسبة العائد للمخاطرة</span>
                  <span className="font-mono font-bold text-[#2AABEE] ltr-nums">
                    1:{rrRatio.toFixed(2)}
                  </span>
                </div>
              )}
            </div>
          );
        })()}

        {/* Margin & Commission Summary */}
        <div className="rounded-2xl bg-[#0E1621] border border-[#232E3C] p-3 text-[11px] space-y-1.5">
          <div className="flex justify-between">
            <span className="text-[#7F91A4]">حجم العقد</span>
            <span className="font-mono text-white ltr-nums">{contractSize.toLocaleString("en-US")}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#7F91A4]">الهامش المطلوب</span>
            <span className="font-mono font-bold text-white ltr-nums">
              {formatCurrency(requiredMargin)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#7F91A4]">العمولة المقدرة</span>
            <span className="font-mono text-amber-400 ltr-nums">
              {formatCurrency(estCommission)}
            </span>
          </div>
        </div>

        {!isFeedConnected && <DisconnectedTradingBanner />}

        <button
          onClick={handleSubmit}
          disabled={!accountId || placeOrder.isPending || !isFeedConnected}
          className={cn(
            "w-full rounded-2xl py-3.5 text-sm font-extrabold text-white transition-all active:scale-[0.98] disabled:opacity-50 shadow-lg",
            side === "BUY"
              ? "bg-[#31B545] hover:bg-[#2ca23e] shadow-[#31B545]/20"
              : "bg-[#E53935] hover:bg-[#d32f2f] shadow-[#E53935]/20",
          )}
        >
          {!accountId
            ? "اختر باقة تحدي للبدء"
            : !isFeedConnected
              ? "انقطع الاتصال"
              : placeOrder.isPending
                ? "جاري التنفيذ..."
                : `${side === "BUY" ? "تنفيذ شراء" : "تنفيذ بيع"} ${quantity} ${symbol}`}
        </button>
      </div>
    </div>
  );
}
