import { useQuery } from "@tanstack/react-query";
import { Lock, ShieldCheck, Trophy, Unlock, User, Wallet, Zap } from "lucide-react";
import { useAuthStore } from "../services/auth.ts";
import { useTradingStore } from "../services/store.tsx";
import { formatCurrency, cn } from "../lib/utils.ts";
import { hapticImpact } from "../lib/telegram.ts";
import type { Account } from "../services/schemas.ts";

interface FeedHealthResponse {
  status?: string;
  mt5Connected?: boolean;
  strictMode?: boolean;
  primarySource?: string;
}

export interface TeleTradeHeaderProps {
  account: Account | undefined;
  onOpenTiers: () => void;
  onOpenPayout: () => void;
}

export function TeleTradeHeader({ account, onOpenTiers, onOpenPayout }: TeleTradeHeaderProps) {
  const { user, setIsAuthModalOpen, setIsProfileModalOpen } = useAuthStore();
  const accounts = useTradingStore((s) => s.accounts);
  const activeAccount = account ?? accounts[0];

  const { data: feedHealth } = useQuery<FeedHealthResponse>({
    queryKey: ["feed-health"],
    queryFn: async () => {
      const res = await fetch("/api/market-data/health");
      if (!res.ok) return {};
      return (await res.json()) as FeedHealthResponse;
    },
    refetchInterval: 15_000,
    staleTime: 10_000,
  });
  const isMt5Live = Boolean(feedHealth?.mt5Connected);

  const startingBalance = activeAccount?.startingBalance ?? activeAccount?.template?.startingBalance ?? 0;
  const equity = activeAccount?.equity ?? 0;
  const dailyStart = activeAccount?.dailyStartEquity ?? startingBalance;
  const dailyDdMax = activeAccount?.ddDailyMax ?? 3;
  const maxDdMax = activeAccount?.ddTotalMax ?? 5;
  const profitTargetPct = activeAccount?.profitTargetPercent ?? 10;
  const qualifyingProfit = activeAccount?.qualifyingProfit ?? 0;
  const targetAmount = activeAccount?.profitTargetAmount ?? (startingBalance * profitTargetPct) / 100;

  const dailyLossPct =
    dailyStart > 0 ? Math.max(0, ((dailyStart - equity) / dailyStart) * 100) : 0;
  const dailyDdBar = Math.min(100, (dailyLossPct / dailyDdMax) * 100);

  const profitProgressPct =
    targetAmount > 0 ? Math.min(100, Math.max(0, (qualifyingProfit / targetAmount) * 100)) : 0;

  const isPassed = activeAccount?.status === "PASSED";
  const isFailed = activeAccount?.status === "FAILED";
  const hasAccount = Boolean(activeAccount);

  const statusBadge = !hasAccount
    ? { label: "بلا تحدي", cls: "bg-[#232E3C] text-[#7F91A4]" }
    : isPassed
      ? { label: "ناجح ✓", cls: "bg-[#31B545]/20 text-[#31B545] border border-[#31B545]/40" }
      : isFailed
        ? { label: "فشل", cls: "bg-[#E53935]/20 text-[#E53935] border border-[#E53935]/40" }
        : { label: "نشط", cls: "bg-[#2AABEE]/15 text-[#2AABEE] border border-[#2AABEE]/30" };

  return (
    <header className="flex items-center justify-between gap-2 px-3 py-2 bg-[#17212B] border-b border-[#232E3C] shrink-0 overflow-x-auto no-scrollbar">
      {/* Right (RTL Start): TeleTrade Brand + User Avatar */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#2AABEE] shadow-md shadow-[#2AABEE]/25 shrink-0">
            <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 text-white fill-current">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.74-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38z" />
            </svg>
          </div>
          <div className="leading-tight hidden sm:block">
            <div className="text-sm font-extrabold tracking-tight text-white flex items-center gap-1.5">
              <span>TeleTrade</span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold border",
                  isMt5Live
                    ? "bg-[#31B545]/15 text-[#31B545] border-[#31B545]/30"
                    : "bg-[#2AABEE]/15 text-[#2AABEE] border-[#2AABEE]/30",
                )}
                title={isMt5Live ? "متصل مباشرة بمحرك أسعار MetaTrader 5" : "بث أسعار حي"}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full animate-pulse",
                    isMt5Live ? "bg-[#31B545]" : "bg-[#2AABEE]",
                  )}
                />
                {isMt5Live ? "MT5 مباشر" : "بث حي"}
              </span>
            </div>
            <div className="text-[10px] text-[#7F91A4]">تحديات التداول</div>
          </div>
        </div>

        <div className="h-6 w-px bg-[#232E3C] hidden sm:block" />

        {/* User Profile Pill */}
        {user ? (
          <button
            onClick={() => {
              hapticImpact("light");
              setIsProfileModalOpen(true);
            }}
            className="flex items-center gap-2 rounded-full bg-[#0E1621] border border-[#232E3C] hover:border-[#2AABEE]/50 py-1 pr-1.5 pl-3 transition-colors"
          >
            {user.photo_url ? (
              <img
                src={user.photo_url}
                alt={user.first_name || "المتداول"}
                className="h-6 w-6 rounded-full object-cover border border-[#2AABEE]/40"
              />
            ) : (
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2AABEE]/20 text-[#2AABEE] text-xs font-bold">
                {(user.first_name || user.username || "T").slice(0, 1).toUpperCase()}
              </div>
            )}
            <span className="text-xs font-semibold text-white max-w-[90px] truncate hidden sm:inline">
              {user.first_name || user.username || "متداول"}
            </span>
          </button>
        ) : (
          <button
            onClick={() => {
              hapticImpact("light");
              setIsAuthModalOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-full bg-[#2AABEE]/15 border border-[#2AABEE]/40 hover:bg-[#2AABEE]/25 px-3 py-1.5 text-xs font-bold text-[#2AABEE] transition-colors"
          >
            <User className="h-3.5 w-3.5" />
            <span>دخول</span>
          </button>
        )}
      </div>

      {/* Center: Live Equity + Daily Drawdown & Profit Target Progress Bars */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <div className="flex items-center gap-2 rounded-2xl bg-[#0E1621] border border-[#232E3C] px-3 py-1">
          <Wallet className="h-3.5 w-3.5 text-[#2AABEE] shrink-0" />
          <div className="leading-tight">
            <div className="text-[10px] text-[#7F91A4] font-semibold flex items-center gap-1.5">
              <span>رصيد المسابقة</span>
              <span className={cn("rounded-full px-1.5 py-0 text-[9px] font-bold", statusBadge.cls)}>
                {statusBadge.label}
              </span>
            </div>
            <div className="text-xs sm:text-sm font-mono font-bold text-white ltr-nums">
              {hasAccount ? formatCurrency(equity) : "$0.00"}
            </div>
          </div>
        </div>

        {/* Daily Drawdown Bar (3%) */}
        <div
          className="hidden md:flex flex-col gap-0.5 w-32 rounded-xl bg-[#0E1621] border border-[#232E3C] px-2.5 py-1.5"
          title={`حد الخسارة اليومي ${dailyDdMax}% | أقصى خسارة ${maxDdMax}%`}
        >
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-[#7F91A4] font-semibold">التراجع اليومي</span>
            <span
              className={cn(
                "font-mono font-bold ltr-nums",
                dailyLossPct >= dailyDdMax * 0.7 ? "text-[#E53935]" : "text-white",
              )}
            >
              {dailyLossPct.toFixed(2)}%/{dailyDdMax}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#232E3C] overflow-hidden">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-300",
                dailyDdBar >= 70 ? "bg-[#E53935]" : dailyDdBar >= 40 ? "bg-amber-400" : "bg-[#2AABEE]",
              )}
              style={{ width: `${dailyDdBar}%` }}
            />
          </div>
        </div>

        {/* Profit Target Bar (10%) */}
        <div
          className="hidden md:flex flex-col gap-0.5 w-32 rounded-xl bg-[#0E1621] border border-[#232E3C] px-2.5 py-1.5"
          title={`الربح المؤهل (≥30 ثانية وبحد أقصى 40% لكل صفقة): $${qualifyingProfit.toFixed(2)} من $${targetAmount.toFixed(2)}`}
        >
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-[#7F91A4] font-semibold flex items-center gap-0.5">
              <Trophy className="h-2.5 w-2.5 text-[#31B545]" />
              هدف الربح
            </span>
            <span className="font-mono font-bold text-[#31B545] ltr-nums">
              {profitProgressPct.toFixed(0)}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#232E3C] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#31B545] transition-all duration-300"
              style={{ width: `${profitProgressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Left (RTL End): Challenge Tiers & Payout Request CTA */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={() => {
            hapticImpact("light");
            onOpenTiers();
          }}
          className="flex items-center gap-1.5 rounded-full bg-[#2AABEE] hover:bg-[#229ED9] px-3 py-1.5 text-xs font-bold text-white shadow-sm shadow-[#2AABEE]/20 transition-all active:scale-95"
        >
          <Zap className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">باقات التحدي</span>
          <span className="sm:hidden">التحديات</span>
        </button>

        <button
          onClick={() => {
            hapticImpact("light");
            onOpenPayout();
          }}
          className={cn(
            "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold border transition-all active:scale-95",
            isPassed
              ? "bg-[#31B545] hover:bg-[#2ca23e] border-[#31B545] text-white shadow-sm shadow-[#31B545]/25"
              : "bg-[#0E1621] border-[#232E3C] text-[#7F91A4] hover:border-[#2AABEE]/40 hover:text-white",
          )}
          title={isPassed ? "حسابك مؤهل لسحب الأرباح" : "سحب الأرباح يُفتح فقط بعد اجتياز التحدي"}
        >
          {isPassed ? (
            <Unlock className="h-3.5 w-3.5" />
          ) : (
            <Lock className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">سحب الأرباح</span>
          {isPassed && <ShieldCheck className="h-3.5 w-3.5 hidden lg:inline" />}
        </button>
      </div>
    </header>
  );
}
