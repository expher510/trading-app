import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Shield, Sparkles, Trophy, X, Zap } from "lucide-react";
import { api, type ChallengeTier } from "../services/api.ts";
import { useAuthStore } from "../services/auth.ts";
import { hapticImpact, hapticNotification, openPaymentLink } from "../lib/telegram.ts";
import { toast } from "../services/toast.ts";
import { cn } from "../lib/utils.ts";

interface ChallengeTiersModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ChallengeTiersModal({ isOpen, onClose }: ChallengeTiersModalProps) {
  const { user, setIsAuthModalOpen } = useAuthStore();
  const [tiers, setTiers] = useState<ChallengeTier[]>([]);
  const [envMode, setEnvMode] = useState<string>("sandbox");
  const [loading, setLoading] = useState(false);
  const [buyingTierId, setBuyingTierId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    api
      .getChallengeTiers()
      .then((res) => {
        setTiers(res.tiers || []);
        setEnvMode(res.env || "sandbox");
      })
      .catch(() => {
        toast.error("خطأ", "تعذر تحميل باقات التحدي حالياً.");
      })
      .finally(() => setLoading(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const handleBuyTier = async (tier: ChallengeTier) => {
    hapticImpact("medium");
    if (!user) {
      onClose();
      setIsAuthModalOpen(true);
      toast.info("تسجيل الدخول مطلوب", "يرجى تسجيل الدخول أولاً قبل شراء التحدي.");
      return;
    }

    setBuyingTierId(tier.id);
    try {
      const res = await api.createChallengeInvoice(tier.id);
      if (res.invoice_url) {
        hapticNotification("success");
        toast.success("جاري فتح صفحة الدفع", "سيتم تفعيل حسابك تلقائياً فور تأكيد التحويل.");
        openPaymentLink(res.invoice_url);
      } else {
        throw new Error("لم يتم استلام رابط الدفع.");
      }
    } catch (err: any) {
      hapticNotification("error");
      toast.error("تعذر إنشاء الفاتورة", err?.message || "حاول مرة أخرى.");
    } finally {
      setBuyingTierId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end md:items-center justify-center bg-black/75 backdrop-blur-sm p-0 md:p-4"
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-3xl max-h-[90vh] overflow-y-auto rounded-t-3xl md:rounded-2xl bg-[#0E1621] border-t md:border border-[#232E3C] p-5 shadow-2xl animate-slide-up md:animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Sheet Grabber */}
        <div className="flex justify-center pb-3 md:hidden">
          <div className="h-1 w-10 rounded-full bg-[#232E3C]" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#232E3C]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#2AABEE]/15 text-[#2AABEE]">
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
                باقات تحدي TeleTrade
                {envMode === "sandbox" && (
                  <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                    وضع تجريبي (Sandbox)
                  </span>
                )}
              </h2>
              <p className="text-xs text-[#7F91A4]">
                اختر حجم الحساب وادفع بالعملات الرقمية عبر NOWPayments — تفعيل فوري تلقائي
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#7F91A4] hover:bg-[#17212B] hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Rules Strip */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          <div className="rounded-2xl bg-[#17212B] border border-[#232E3C] p-2.5">
            <div className="text-[10px] text-[#7F91A4]">هدف الربح</div>
            <div className="text-sm font-bold text-[#31B545] ltr-nums">10%</div>
          </div>
          <div className="rounded-2xl bg-[#17212B] border border-[#232E3C] p-2.5">
            <div className="text-[10px] text-[#7F91A4]">التراجع اليومي</div>
            <div className="text-sm font-bold text-amber-400 ltr-nums">3%</div>
          </div>
          <div className="rounded-2xl bg-[#17212B] border border-[#232E3C] p-2.5">
            <div className="text-[10px] text-[#7F91A4]">أقصى خسارة</div>
            <div className="text-sm font-bold text-[#E53935] ltr-nums">5%</div>
          </div>
          <div className="rounded-2xl bg-[#17212B] border border-[#232E3C] p-2.5">
            <div className="text-[10px] text-[#7F91A4]">قاعدة التناسق</div>
            <div className="text-sm font-bold text-[#2AABEE] ltr-nums">40% / ≥30s</div>
          </div>
        </div>

        {/* Tiers Grid */}
        <div className="mt-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 gap-2 text-[#7F91A4]">
              <Loader2 className="h-7 w-7 animate-spin text-[#2AABEE]" />
              <span className="text-xs">جاري تحميل الباقات...</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {tiers.map((tier, idx) => {
                const isPopular = idx === 1 || tier.slug === "pro-5k";
                const isBuying = buyingTierId === tier.id;

                return (
                  <div
                    key={tier.id}
                    className={cn(
                      "relative flex flex-col justify-between rounded-2xl bg-[#17212B] border p-4 transition-all",
                      isPopular
                        ? "border-[#2AABEE] shadow-lg shadow-[#2AABEE]/10"
                        : "border-[#232E3C] hover:border-[#2AABEE]/40",
                    )}
                  >
                    {isPopular && (
                      <div className="absolute -top-2.5 left-4 flex items-center gap-1 rounded-full bg-[#2AABEE] px-2.5 py-0.5 text-[10px] font-bold text-white">
                        <Sparkles className="h-3 w-3" />
                        الأكثر طلباً
                      </div>
                    )}

                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-base font-extrabold text-white">{tier.nameAr}</h3>
                          <p className="text-[11px] text-[#7F91A4] mt-0.5">
                            {tier.descriptionAr || tier.nameEn}
                          </p>
                        </div>
                        <div className="text-left ltr-nums">
                          <div className="text-xl font-black text-[#2AABEE] font-mono">
                            ${tier.priceUsd.toFixed(0)}
                          </div>
                          <div className="text-[10px] text-[#7F91A4]">رسوم لمرة واحدة</div>
                        </div>
                      </div>

                      <div className="mt-3 rounded-xl bg-[#0E1621] border border-[#232E3C] px-3 py-2 flex items-center justify-between">
                        <span className="text-xs text-[#7F91A4]">رصيد الحساب الافتراضي</span>
                        <span className="text-lg font-mono font-black text-white ltr-nums">
                          ${tier.accountSize.toLocaleString("en-US")}
                        </span>
                      </div>

                      <ul className="mt-3 space-y-1.5 text-xs text-[#C7D3DF]">
                        <li className="flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#31B545] shrink-0" />
                          <span>نسبة مشاركة الأرباح: {tier.profitSplitPct}% لك</span>
                        </li>
                        <li className="flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#2AABEE] shrink-0" />
                          <span>الرافعة المالية حتى 1:{tier.maxLeverage}</span>
                        </li>
                        <li className="flex items-center gap-1.5">
                          <Shield className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                          <span>تراجع يومي {tier.dailyDdPct}% • أقصى خسارة {tier.maxDdPct}%</span>
                        </li>
                      </ul>
                    </div>

                    <button
                      onClick={() => handleBuyTier(tier)}
                      disabled={Boolean(buyingTierId)}
                      className={cn(
                        "mt-4 w-full flex items-center justify-center gap-2 rounded-2xl py-3 text-xs font-bold transition-all active:scale-[0.98] disabled:opacity-60",
                        isPopular
                          ? "bg-[#2AABEE] hover:bg-[#229ED9] text-white"
                          : "bg-[#232E3C] hover:bg-[#2AABEE] text-white",
                      )}
                    >
                      {isBuying ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          جاري إنشاء فاتورة الدفع...
                        </>
                      ) : (
                        <>
                          <Zap className="h-4 w-4" />
                          ابدأ التحدي الآن (${tier.priceUsd.toFixed(0)})
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
