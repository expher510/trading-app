import { create } from "zustand";
import {
  getTelegramInitData,
  getTelegramUser,
  initTelegramSdk,
  isTelegramWebApp,
} from "../lib/telegram.ts";
import { wsClient } from "./ws.ts";

export interface UserProfile {
  id: string;
  email?: string | null;
  telegram_id?: number | null;
  first_name?: string | null;
  username?: string | null;
  photo_url?: string | null;
  created_at?: string;
}

const TOKEN_KEY = "teletrade_token";
const USER_KEY = "teletrade_user";

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const token = getAuthToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const initData = getTelegramInitData();
  if (initData) headers["X-Telegram-Init-Data"] = initData;
  return headers;
}

interface AuthState {
  user: UserProfile | null;
  token: string | null;
  isTelegram: boolean;
  isLoading: boolean;
  isAuthModalOpen: boolean;
  isProfileModalOpen: boolean;
  isTiersModalOpen: boolean;
  isPayoutModalOpen: boolean;
  setSession: (user: UserProfile, token: string) => void;
  setUser: (user: UserProfile | null) => void;
  setIsAuthModalOpen: (open: boolean) => void;
  setIsProfileModalOpen: (open: boolean) => void;
  setIsTiersModalOpen: (open: boolean) => void;
  setIsPayoutModalOpen: (open: boolean) => void;
  initAuth: () => Promise<void>;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: getAuthToken(),
  isTelegram: false,
  isLoading: true,
  isAuthModalOpen: false,
  isProfileModalOpen: false,
  isTiersModalOpen: false,
  isPayoutModalOpen: false,

  setIsAuthModalOpen: (open) => set({ isAuthModalOpen: open }),
  setIsProfileModalOpen: (open) => set({ isProfileModalOpen: open }),
  setIsTiersModalOpen: (open) => set({ isTiersModalOpen: open }),
  setIsPayoutModalOpen: (open) => set({ isPayoutModalOpen: open }),

  setSession: (user, token) => {
    try {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {
      // ignore storage errors
    }
    set({ user, token });
    wsClient.reauthenticate(token);
  },

  setUser: (user) => {
    set({ user });
    if (user) {
      try {
        localStorage.setItem(USER_KEY, JSON.stringify(user));
      } catch {
        // ignore
      }
    } else {
      try {
        localStorage.removeItem(USER_KEY);
      } catch {
        // ignore
      }
    }
  },

  logout: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {
      // ignore
    }
    set({ user: null, token: null, isAuthModalOpen: true });
  },

  initAuth: async () => {
    try {
      initTelegramSdk();
      const insideTg = isTelegramWebApp();
      const initData = getTelegramInitData();
      const tgUser = getTelegramUser();

      if (insideTg && initData) {
        set({ isTelegram: true });
        const res = await fetch("/api/user/telegram-auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ initData }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.status === "success" && data.user && data.token) {
            // Merge Telegram photo_url if initDataUnsafe has it
            const mergedUser: UserProfile = {
              ...data.user,
              photo_url: data.user.photo_url || tgUser?.photo_url || null,
            };
            get().setSession(mergedUser, data.token);
            set({ isLoading: false });
            return;
          }
        }
      }

      // Web session fallback via stored JWT
      const token = getAuthToken();
      if (token) {
        const res = await fetch("/api/user/me", {
          headers: getAuthHeaders(),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.status === "success" && data.user) {
            get().setUser(data.user);
            wsClient.reauthenticate(token);
            set({ token, isLoading: false });
            return;
          }
        } else if (res.status === 401) {
          localStorage.removeItem(TOKEN_KEY);
          localStorage.removeItem(USER_KEY);
          set({ token: null, user: null });
        }
      }

      set({ isLoading: false });
    } catch {
      set({ isLoading: false });
    }
  },
}));
