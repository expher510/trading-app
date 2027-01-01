import { KeyRound, Loader2, Lock, Mail, User, X } from "lucide-react";
import { useState } from "react";
import { useAuthStore } from "../services/auth.ts";
import { useTradingStore } from "../services/store.tsx";
import { hapticImpact, hapticNotification } from "../lib/telegram.ts";

export function AuthModal() {
  const { isAuthModalOpen, setIsAuthModalOpen, setSession } = useAuthStore();
  const loadAccounts = useTradingStore((s) => s.loadAccounts);
  const [tab, setTab] = useState<"LOGIN" | "REGISTER" | "LINK_CODE">("LOGIN");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [linkCodeInput, setLinkCodeInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  if (!isAuthModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    hapticImpact("light");
    setLoading(true);
    setErrorMsg("");

    try {
      if (tab === "LINK_CODE") {
        const cleanCode = linkCodeInput.trim().replace(/[\s-]/g, "");
        if (cleanCode.length !== 6) {
          setErrorMsg("يرجى إدخال كود الربط المكون من 6 أرقام.");
          return;
        }
        const res = await fetch("/api/user/redeem-link-code", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: cleanCode }),
        });
        const data = await res.json();
        if (res.ok && data.status === "success" && data.user && data.token) {
          hapticNotification("success");
          setSession(data.user, data.token);
          await loadAccounts();
          setIsAuthModalOpen(false);
        } else {
          hapticNotification("error");
          setErrorMsg(data.message || "كود الربط غير صالح أو منتهي الصلاحية.");
        }
        return;
      }

      const endpoint = tab === "LOGIN" ? "/api/user/login" : "/api/user/register";
      const body =
        tab === "LOGIN"
          ? { email: email.trim(), password }
          : { email: email.trim(), password, firstName: firstName.trim() || "متداول" };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (res.ok && data.status === "success" && data.user && data.token) {
        hapticNotification("success");
        setSession(data.user, data.token);
        await loadAccounts();
        setIsAuthModalOpen(false);
      } else {
        hapticNotification("error");
        setErrorMsg(data.message || "حدث خطأ أثناء تسجيل الدخول.");
      }
    } catch (err: any) {
      hapticNotification("error");
      setErrorMsg("تعذر الاتصال بالخادم: " + (err?.message || "خطأ في الشبكة"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end md:items-center justify-center bg-black/75 p-0 md:p-4 backdrop-blur-sm"
      onClick={() => setIsAuthModalOpen(false)}
    >
      <div
        className="w-full md:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl md:rounded-2xl border-t md:border border-[#232E3C] bg-[#0E1621] p-5 sm:p-6 shadow-2xl text-white animate-slide-up md:animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pb-3 md:hidden">
          <div className="h-1 w-10 rounded-full bg-[#232E3C]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#232E3C] pb-4">
          <div>
            <h3 className="text-lg font-extrabold text-white">حساب TeleTrade</h3>
            <p className="text-xs text-[#7F91A4]">سجل الدخول لإدارة تحدياتك وصفقاتك بأمان</p>
          </div>
          <button
            onClick={() => setIsAuthModalOpen(false)}
            className="rounded-xl p-1.5 text-[#7F91A4] hover:bg-[#17212B] hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="mt-4 grid grid-cols-3 gap-1 rounded-full bg-[#17212B] p-1 border border-[#232E3C]">
          <button
            type="button"
            onClick={() => {
              setTab("LOGIN");
              setErrorMsg("");
            }}
            className={`rounded-full py-2 text-xs font-bold transition-all ${
              tab === "LOGIN" ? "bg-[#2AABEE] text-white" : "text-[#7F91A4] hover:text-white"
            }`}
          >
            دخول
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("REGISTER");
              setErrorMsg("");
            }}
            className={`rounded-full py-2 text-xs font-bold transition-all ${
              tab === "REGISTER" ? "bg-[#2AABEE] text-white" : "text-[#7F91A4] hover:text-white"
            }`}
          >
            حساب جديد
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("LINK_CODE");
              setErrorMsg("");
            }}
            className={`rounded-full py-2 text-xs font-bold transition-all flex items-center justify-center gap-1 ${
              tab === "LINK_CODE" ? "bg-[#2AABEE] text-white" : "text-[#7F91A4] hover:text-white"
            }`}
          >
            <KeyRound className="h-3 w-3" />
            كود الربط
          </button>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-2xl border border-[#E53935]/40 bg-[#E53935]/10 p-3 text-xs text-[#E53935]">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {tab === "LINK_CODE" ? (
            <div className="space-y-3">
              <div className="rounded-2xl border border-[#232E3C] bg-[#17212B] p-3 text-xs text-[#C7D3DF] leading-relaxed space-y-1">
                <p className="font-bold text-[#2AABEE]">ربط حساب Telegram بالويب</p>
                <p>1. افتح حسابك من داخل TeleTrade Mini App واضغط "توليد كود ربط".</p>
                <p>2. أدخل الكود المكون من 6 أرقام هنا لفتح نفس حسابك مباشرة.</p>
              </div>
              <input
                type="text"
                maxLength={7}
                required
                placeholder="مثال: 748291"
                value={linkCodeInput}
                onChange={(e) => setLinkCodeInput(e.target.value)}
                className="w-full text-center tracking-widest font-mono text-xl font-bold rounded-2xl border border-[#232E3C] bg-[#17212B] px-4 py-3 text-[#2AABEE] ltr-nums"
              />
              <button
                type="submit"
                disabled={loading || linkCodeInput.trim().length < 6}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#2AABEE] hover:bg-[#229ED9] py-3.5 text-sm font-bold text-white transition-all active:scale-[0.98] disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "تأكيد وربط الحساب"}
              </button>
            </div>
          ) : (
            <>
              {tab === "REGISTER" && (
                <div>
                  <label className="block text-xs font-semibold text-[#C7D3DF] mb-1">الاسم:</label>
                  <div className="flex items-center gap-2 rounded-2xl border border-[#232E3C] bg-[#17212B] px-3 py-2.5">
                    <User className="h-4 w-4 text-[#7F91A4]" />
                    <input
                      type="text"
                      placeholder="اسمك"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="w-full bg-transparent border-0 p-0 text-xs text-white focus:ring-0"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#C7D3DF] mb-1">البريد الإلكتروني:</label>
                <div className="flex items-center gap-2 rounded-2xl border border-[#232E3C] bg-[#17212B] px-3 py-2.5">
                  <Mail className="h-4 w-4 text-[#7F91A4]" />
                  <input
                    type="email"
                    required
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-transparent border-0 p-0 text-xs text-white focus:ring-0 ltr-nums text-right"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#C7D3DF] mb-1">كلمة المرور:</label>
                <div className="flex items-center gap-2 rounded-2xl border border-[#232E3C] bg-[#17212B] px-3 py-2.5">
                  <Lock className="h-4 w-4 text-[#7F91A4]" />
                  <input
                    type="password"
                    required
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-transparent border-0 p-0 text-xs text-white focus:ring-0 ltr-nums text-right"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="mt-2 w-full flex items-center justify-center gap-2 rounded-2xl bg-[#2AABEE] hover:bg-[#229ED9] py-3.5 text-sm font-bold text-white transition-all active:scale-[0.98] disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : tab === "LOGIN" ? (
                  "تسجيل الدخول"
                ) : (
                  "إنشاء حساب TeleTrade"
                )}
              </button>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
