import { useEffect, useState } from "react";
import { TradingPage } from "./pages/TradingPage.tsx";
import { AdminPage } from "./pages/AdminPage.tsx";
import { useAuthStore as useAppAuth } from "./services/auth.ts";
import { useAuthStore, useTradingStore } from "./services/store.tsx";
import { AuthModal } from "./components/AuthModal.tsx";
import { wsClient } from "./services/ws.ts";

/**
 * TeleTrade entry point — Telegram Mini App & Standalone Web Platform.
 */
export function App() {
  const [ready, setReady] = useState(false);
  const [isAdminRoute, setIsAdminRoute] = useState(() => {
    return (
      window.location.pathname.startsWith("/admin") ||
      window.location.hash.startsWith("#admin")
    );
  });

  const loadSymbols = useTradingStore((s) => s.loadSymbols);
  const loadAccounts = useTradingStore((s) => s.loadAccounts);
  const initAppAuth = useAppAuth((s) => s.initAuth);

  useEffect(() => {
    const handlePopState = () => {
      setIsAdminRoute(
        window.location.pathname.startsWith("/admin") ||
          window.location.hash.startsWith("#admin"),
      );
    };
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("hashchange", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("hashchange", handlePopState);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      useAuthStore.setState({ isDemo: false });
      await initAppAuth();
      wsClient.connect(useAppAuth.getState().token || undefined);
      await Promise.all([loadSymbols(), loadAccounts()]);
      if (!cancelled) setReady(true);
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, [loadSymbols, loadAccounts, initAppAuth]);

  if (isAdminRoute) {
    return <AdminPage />;
  }

  if (!ready) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-[#0E1621] text-[#7F91A4]">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2AABEE] shadow-lg shadow-[#2AABEE]/25 animate-pulse">
          <svg viewBox="0 0 24 24" className="h-7 w-7 text-white fill-current">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.74-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38z" />
          </svg>
        </div>
        <div className="text-sm font-bold text-white">TeleTrade</div>
        <div className="text-xs text-[#7F91A4]">جاري تحميل منصة التداول...</div>
      </div>
    );
  }

  return (
    <>
      <TradingPage />
      <AuthModal />
    </>
  );
}
