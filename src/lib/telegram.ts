import WebApp from "@twa-dev/sdk";

export interface TelegramUserInfo {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

let initialized = false;

export function isTelegramWebApp(): boolean {
  try {
    return Boolean(WebApp?.initData && WebApp.initData.length > 0);
  } catch {
    return false;
  }
}

export function initTelegramSdk(): void {
  if (initialized) return;
  initialized = true;
  try {
    WebApp.ready();
    WebApp.expand();
    if (typeof WebApp.setHeaderColor === "function") {
      WebApp.setHeaderColor("#0E1621");
    }
    if (typeof WebApp.setBackgroundColor === "function") {
      WebApp.setBackgroundColor("#0E1621");
    }
  } catch {
    // Running outside Telegram WebApp container (standard desktop/mobile browser)
  }
}

export function getTelegramInitData(): string {
  try {
    if (WebApp?.initData) return WebApp.initData;
  } catch {
    // ignore
  }
  if (typeof window !== "undefined") {
    try {
      const hashStr = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
      const searchStr = window.location.search.startsWith("?") ? window.location.search.slice(1) : "";
      const params = new URLSearchParams(hashStr.includes("tgWebAppData") ? hashStr : searchStr);
      const data = params.get("tgWebAppData");
      if (data) return data;
    } catch {
      // ignore
    }
  }
  return "";
}

export function getTelegramUser(): TelegramUserInfo | null {
  try {
    const u = WebApp?.initDataUnsafe?.user as TelegramUserInfo | undefined;
    if (u?.id) return u;
  } catch {
    // ignore
  }
  const raw = getTelegramInitData();
  if (raw) {
    try {
      const params = new URLSearchParams(raw);
      const userStr = params.get("user");
      if (userStr) {
        const parsed = JSON.parse(userStr) as TelegramUserInfo;
        if (parsed?.id) return parsed;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export function hapticImpact(style: "light" | "medium" | "heavy" | "rigid" | "soft" = "medium"): void {
  try {
    WebApp?.HapticFeedback?.impactOccurred(style);
  } catch {
    // Unsupported outside Telegram
  }
}

export function hapticNotification(type: "success" | "warning" | "error"): void {
  try {
    WebApp?.HapticFeedback?.notificationOccurred(type);
  } catch {
    // Unsupported outside Telegram
  }
}

export function openPaymentLink(url: string): void {
  try {
    if (isTelegramWebApp() && typeof WebApp.openLink === "function") {
      WebApp.openLink(url);
      return;
    }
  } catch {
    // Fallback to standard browser redirect
  }
  window.location.href = url;
}
