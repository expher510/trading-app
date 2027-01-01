import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  LogOut,
  Receipt,
  Trophy,
  User,
  X,
  Zap,
} from "lucide-react";
import { getAuthHeaders, useAuthStore } from "../services/auth.ts";
import { api } from "../services/api.ts";
import { useTradingStore } from "../services/store.tsx";
import { formatCurrency, formatDate, cn } from "../lib/utils.ts";
import { toast } from "../services/toast.ts";

interface UserProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenDeposit?: () => void;
}

export function UserProfileModal({ isOpen, onClose, onOpenDeposit }: UserProfileModalProps) {
  const { user, logout } = useAuthStore();
  const accounts = useTradingStore((s) => s.accounts);
  const [tab, setTab] = useState<"accounts" | "payments" | "link">("accounts");
  const [payments, setPayments] = useState<any[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen || !user) return;
    setLoadingPayments(true);
    api
      .getMyPayments()
      .then((res) => setPayments(res.payments || []))
      .catch(() => {})
      .finally(() => setLoadingPayments(false));
  }, [isOpen, user]);

  if (!isOpen || !user) return null;

  const handleGenerateCode = async () => {
    setGeneratingCode(true);
    try {
      const res = await fetch("/api/user/generate-link-code", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
      });
      const data = await res.json();
      if (res.ok && data.code) {
        setLinkCode(data.code);
        toast.success("تم إنشاء كود الربط", "صالح لمدة 15 دقيقة");
      } else {
        toast.error("خطأ", data.message || "تعذر إنشاء الكود");
      }
    } catch {
      toast.error("خطأ", "تعذر الاتصال بالخادم");
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleCopyCode = () => {
    if (!linkCode) return;
    navigator.clipboard.writeText(linkCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end md:items-center justify-center bg-black/75 p-0 md:p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl md:rounded-2xl border-t md:border border-[#232E3C] bg-[#0E1621] p-5 shadow-2xl text-white animate-slide-up md:animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pb-3 md:hidden">
          <div className="h-1 w-10 rounded-full bg-[#232E3C]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#232E3C] pb-4">
          <div className="flex items-center gap-3">
            {user.photo_url ? (
              <img
                src={user.photo_url}
                alt={user.first_name || "متداول"}
                className="h-11 w-11 rounded-full object-cover border-2 border-[#2AABEE]"
              />
            ) : (
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#2AABEE]/20 text-[#2AABEE]">
                <User className="h-5 w-5" />
              </div>
            )}
            <div>
              <h3 className="text-base font-extrabold text-white">
                {user.first_name || user.username || "متداول TeleTrade"}
              </h3>
              <p className="text-xs text-[#7F91A4] ltr-nums text-right">
                {user.email || (user.username ? `@${user.username}` : `ID: ${user.id.slice(0, 8)}`)}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#7F91A4] hover:bg-[#17212B] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="mt-4 grid grid-cols-3 gap-1 rounded-full bg-[#17212B] p-1 border border-[#232E3C]">
          <button
            onClick={() => setTab("accounts")}
            className={cn(
              "rounded-full py-2 text-xs font-bold flex items-center justify-center gap-1 transition-all",
              tab === "accounts" ? "bg-[#2AABEE] text-white" : "text-[#7F91A4] hover:text-white",
            )}
          >
            <Trophy className="h-3.5 w-3.5" />
            تحدياتي
          </button>
          <button
            onClick={() => setTab("payments")}
            className={cn(
              "rounded-full py-2 text-xs font-bold flex items-center justify-center gap-1 transition-all",
              tab === "payments" ? "bg-[#2AABEE] text-white" : "text-[#7F91A4] hover:text-white",
            )}
          >
            <Receipt className="h-3.5 w-3.5" />
            المدفوعات
          </button>
          <button
            onClick={() => setTab("link")}
            className={cn(
              "rounded-full py-2 text-xs font-bold flex items-center justify-center gap-1 transition-all",
              tab === "link" ? "bg-[#2AABEE] text-white" : "text-[#7F91A4] hover:text-white",
            )}
          >
            <KeyRound className="h-3.5 w-3.5" />
            ربط الويب
          </button>
        </div>

        {/* Tab Content */}
        <div className="mt-4 space-y-3">
          {tab === "accounts" && (
            <>
              {accounts.length === 0 ? (
                <div className="rounded-2xl bg-[#17212B] border border-[#232E3C] p-6 text-center space-y-3">
                  <p className="text-xs text-[#7F91A4]">لا يوجد لديك أي حساب تحدي حالياً.</p>
                  {onOpenDeposit && (
                    <button
                      onClick={() => {
                        onClose();
                        onOpenDeposit();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#2AABEE] hover:bg-[#229ED9] px-4 py-2 text-xs font-bold text-white"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      اشترك في باقة تحدي الآن
                    </button>
                  )}
                </div>
              ) : (
                accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="rounded-2xl bg-[#17212B] border border-[#232E3C] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm text-white">
                        {acc.label || acc.template?.name || "حساب تحدي"}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[10px] font-bold",
                          acc.status === "PASSED"
                            ? "bg-[#31B545]/20 text-[#31B545]"
                            : acc.status === "FAILED"
                              ? "bg-[#E53935]/20 text-[#E53935]"
                              : "bg-[#2AABEE]/20 text-[#2AABEE]",
                        )}
                      >
                        {acc.status === "PASSED"
                          ? "اجتاز التحدي"
                          : acc.status === "FAILED"
                            ? `فشل (${acc.failReason || "تجاوز الحد"})`
                            : "نشط"}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-[#0E1621] p-2">
                        <div className="text-[10px] text-[#7F91A4]">الرصيد الحالي</div>
                        <div className="font-mono font-bold text-white ltr-nums">
                          {formatCurrency(acc.equity)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#0E1621] p-2">
                        <div className="text-[10px] text-[#7F91A4]">الربح المؤهل للهدف</div>
                        <div className="font-mono font-bold text-[#31B545] ltr-nums">
                          {formatCurrency(acc.qualifyingProfit ?? 0)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {tab === "payments" && (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {loadingPayments ? (
                <div className="py-8 text-center">
                  <Loader2 className="h-5 w-5 animate-spin text-[#2AABEE] mx-auto" />
                </div>
              ) : payments.length === 0 ? (
                <div className="rounded-2xl bg-[#17212B] border border-[#232E3C] p-6 text-center text-xs text-[#7F91A4]">
                  لا توجد عمليات دفع مسجلة حتى الآن.
                </div>
              ) : (
                payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-2xl bg-[#17212B] border border-[#232E3C] px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-white">{p.tierNameAr}</div>
                      <div className="text-[10px] text-[#7F91A4] font-mono ltr-nums">
                        {formatDate(p.createdAt)} • {p.orderId}
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="font-mono font-bold text-white ltr-nums">
                        ${Number(p.priceAmount).toFixed(2)}
                      </div>
                      <div
                        className={cn(
                          "text-[10px] font-bold",
                          p.status === "completed"
                            ? "text-[#31B545]"
                            : p.status === "failed" || p.status === "expired"
                              ? "text-[#E53935]"
                              : "text-amber-400",
                        )}
                      >
                        {p.status === "completed"
                          ? "مكتمل"
                          : p.status === "failed"
                            ? "فشل"
                            : "قيد الانتظار"}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "link" && (
            <div className="rounded-2xl bg-[#17212B] border border-[#232E3C] p-4 space-y-3 text-center">
              <p className="text-xs text-[#C7D3DF] leading-relaxed">
                أنشئ كود ربط مكوناً من 6 أرقام لتسجيل الدخول إلى نفس حسابك من متصفح سطح المكتب.
              </p>
              {linkCode ? (
                <div className="flex items-center justify-center gap-2 rounded-2xl bg-[#0E1621] border border-[#2AABEE]/40 py-3 px-4">
                  <span className="font-mono text-2xl font-black tracking-widest text-[#2AABEE] ltr-nums">
                    {linkCode}
                  </span>
                  <button
                    onClick={handleCopyCode}
                    className="rounded-xl bg-[#232E3C] p-2 text-white hover:bg-[#2AABEE]"
                  >
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleGenerateCode}
                  disabled={generatingCode}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#2AABEE] hover:bg-[#229ED9] py-3 text-xs font-bold text-white"
                >
                  {generatingCode ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <KeyRound className="h-4 w-4" />
                      توليد كود ربط (صالح 15 دقيقة)
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Logout */}
        <div className="mt-5 pt-3 border-t border-[#232E3C]">
          <button
            onClick={() => {
              logout();
              onClose();
            }}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#E53935]/10 hover:bg-[#E53935]/20 border border-[#E53935]/30 py-2.5 text-xs font-bold text-[#E53935] transition-colors"
          >
            <LogOut className="h-4 w-4" />
            تسجيل الخروج
          </button>
        </div>
      </div>
    </div>
  );
}
