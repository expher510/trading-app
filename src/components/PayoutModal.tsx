import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Loader2, Lock, ShieldCheck, Trophy, Wallet, X } from "lucide-react";
import { api, type PayoutRequestRecord } from "../services/api.ts";
import { useAuthStore } from "../services/auth.ts";
import { hapticImpact, hapticNotification } from "../lib/telegram.ts";
import { toast } from "../services/toast.ts";
import { formatCurrency, cn } from "../lib/utils.ts";
import type { Account } from "../services/schemas.ts";

interface PayoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  account: Account | undefined;
}

export function PayoutModal({ isOpen, onClose, account }: PayoutModalProps) {
  const { user } = useAuthStore();
  const [walletAddress, setWalletAddress] = useState("");
  const [network, setNetwork] = useState<"TRC20" | "BEP20" | "TON" | "ERC20">("TRC20");
  const [submitting, setSubmitting] = useState(false);
  const [payouts, setPayouts] = useState<PayoutRequestRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  const isPassed = account?.status === "PASSED";
  const withdrawable = account?.withdrawableProfit ?? 0;
  const targetProgress = account?.profitTargetProgress ?? 0;
  const qualifyingProfit = account?.qualifyingProfit ?? 0;
  const targetAmount = account?.profitTargetAmount ?? 0;

  useEffect(() => {
    if (!isOpen || !user) return;
    setLoadingList(true);
    api
      .getMyPayouts()
      .then((res) => setPayouts(res.payouts || []))
      .catch(() => {})
      .finally(() => setLoadingList(false));
  }, [isOpen, user]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account || !isPassed) return;
    hapticImpact("medium");
    setSubmitting(true);
    try {
      const res = await api.requestPayout({
        accountId: account.id,
        walletAddress: walletAddress.trim(),
        network,
      });
      hapticNotification("success");
      toast.success("تم إرسال طلب السحب", res.message);
      setWalletAddress("");
      setPayouts((prev) => [res.payout, ...prev]);
    } catch (err: any) {
      hapticNotification("error");
      toast.error("تعذر إرسال الطلب", err?.message || "حاول مرة أخرى.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end md:items-center justify-center bg-black/75 backdrop-blur-sm p-0 md:p-4"
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl md:rounded-2xl bg-[#0E1621] border-t md:border border-[#232E3C] p-5 shadow-2xl animate-slide-up md:animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pb-3 md:hidden">
          <div className="h-1 w-10 rounded-full bg-[#232E3C]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[#232E3C]">
          <div className="flex items-center gap-2.5">
            <div
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-2xl",
                isPassed
                  ? "bg-[#31B545]/15 text-[#31B545]"
                  : "bg-[#232E3C] text-[#7F91A4]",
              )}
            >
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">سحب الأرباح</h2>
              <p className="text-xs text-[#7F91A4]">تحويل مباشر إلى محفظتك الرقمية (USDT)</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#7F91A4] hover:bg-[#17212B] hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="mt-4 space-y-4">
          {!isPassed ? (
            <div className="rounded-2xl bg-[#17212B] border border-[#232E3C] p-5 text-center space-y-3">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#232E3C] text-[#7F91A4]">
                <Lock className="h-7 w-7" />
              </div>
              <h3 className="text-sm font-extrabold text-white">
                سحب الأرباح مغلق حالياً
              </h3>
              <p className="text-xs text-[#7F91A4] leading-relaxed">
                يُفتح طلب سحب الأرباح تلقائياً بمجرد اجتياز حساب التحدي بنسبة ربح 10%
                مع الالتزام بقواعد الحماية (حالة الحساب: <span className="font-mono text-white">PASSED</span>).
              </p>

              {account && (
                <div className="rounded-xl bg-[#0E1621] border border-[#232E3C] p-3 text-right space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#7F91A4] flex items-center gap-1">
                      <Trophy className="h-3.5 w-3.5 text-[#31B545]" />
                      التقدم نحو هدف الربح
                    </span>
                    <span className="font-mono font-bold text-[#31B545] ltr-nums">
                      {formatCurrency(qualifyingProfit)} / {formatCurrency(targetAmount)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#232E3C] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#31B545] transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, targetProgress))}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="rounded-xl bg-[#0E1621] border border-[#232E3C] p-3 text-[11px] text-[#7F91A4] text-right space-y-1">
                <p>• الحد الأدنى لإبقاء الصفقة مفتوحة: <strong className="text-white">30 ثانية</strong></p>
                <p>• قاعدة التناسق: لا تتجاوز أي صفقة <strong className="text-white">40%</strong> من هدف الربح</p>
                <p>• التراجع اليومي: <strong className="text-amber-400">3%</strong> • أقصى خسارة: <strong className="text-[#E53935]">5%</strong></p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="rounded-2xl bg-[#31B545]/10 border border-[#31B545]/30 p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-[#31B545] font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4" />
                    مبروك! حسابك مؤهل للسحب
                  </div>
                  <div className="text-[11px] text-[#C7D3DF] mt-0.5">
                    حصتك من الأرباح ({account?.profitSplitPct ?? 80}%)
                  </div>
                </div>
                <div className="text-2xl font-black font-mono text-[#31B545] ltr-nums">
                  {formatCurrency(withdrawable)}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#C7D3DF] mb-1.5">
                  شبكة الاستلام (USDT)
                </label>
                <div className="grid grid-cols-4 gap-1.5 rounded-2xl bg-[#17212B] p-1 border border-[#232E3C]">
                  {(["TRC20", "BEP20", "TON", "ERC20"] as const).map((net) => (
                    <button
                      type="button"
                      key={net}
                      onClick={() => setNetwork(net)}
                      className={cn(
                        "rounded-xl py-2 text-xs font-bold transition-all ltr-nums",
                        network === net
                          ? "bg-[#2AABEE] text-white"
                          : "text-[#7F91A4] hover:text-white",
                      )}
                    >
                      {net}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#C7D3DF] mb-1.5">
                  عنوان المحفظة
                </label>
                <input
                  type="text"
                  required
                  value={walletAddress}
                  onChange={(e) => setWalletAddress(e.target.value)}
                  placeholder="أدخل عنوان محفظة USDT..."
                  className="w-full rounded-2xl bg-[#17212B] border border-[#232E3C] px-4 py-3 text-xs text-white font-mono ltr-nums placeholder-[#7F91A4]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !walletAddress.trim() || withdrawable <= 0}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#31B545] hover:bg-[#2ca23e] py-3.5 text-sm font-bold text-white transition-all active:scale-[0.98] disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    جاري إرسال الطلب...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    تأكيد طلب سحب {formatCurrency(withdrawable)}
                  </>
                )}
              </button>
            </form>
          )}

          {/* Previous Payout Requests */}
          <div className="pt-2">
            <h4 className="text-xs font-bold text-[#7F91A4] mb-2">سجل طلبات السحب</h4>
            {loadingList ? (
              <div className="py-4 text-center text-xs text-[#7F91A4]">
                <Loader2 className="h-4 w-4 animate-spin mx-auto" />
              </div>
            ) : payouts.length === 0 ? (
              <div className="rounded-2xl bg-[#17212B] border border-[#232E3C] p-3 text-center text-xs text-[#7F91A4]">
                لا توجد طلبات سحب سابقة
              </div>
            ) : (
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {payouts.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-2xl bg-[#17212B] border border-[#232E3C] px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-mono font-bold text-white ltr-nums">
                        {formatCurrency(p.amount)} • {p.network}
                      </div>
                      <div className="text-[10px] text-[#7F91A4] font-mono truncate max-w-[180px] ltr-nums">
                        {p.walletAddress}
                      </div>
                    </div>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[10px] font-bold flex items-center gap-1",
                        p.status === "APPROVED" || p.status === "PAID"
                          ? "bg-[#31B545]/15 text-[#31B545]"
                          : p.status === "REJECTED"
                            ? "bg-[#E53935]/15 text-[#E53935]"
                            : "bg-amber-500/15 text-amber-400",
                      )}
                    >
                      <Clock className="h-3 w-3" />
                      {p.status === "APPROVED" || p.status === "PAID"
                        ? "مكتمل"
                        : p.status === "REJECTED"
                          ? "مرفوض"
                          : "قيد المراجعة"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
