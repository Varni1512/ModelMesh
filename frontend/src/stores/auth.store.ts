import { create } from "zustand";
import type { TenantDto, UserDto } from "@/lib/api/types";

export const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SESSION_STARTED_KEY = "mm_session_started_at";

export function isSessionExpired(): boolean {
  try {
    const raw = window.localStorage.getItem(SESSION_STARTED_KEY);
    if (!raw) return false;
    const startedAt = Number(raw);
    if (!Number.isFinite(startedAt)) return false;
    return Date.now() - startedAt >= SESSION_MAX_AGE_MS;
  } catch {
    return false;
  }
}

interface AuthState {
  accessToken: string | null;
  user: UserDto | null;
  tenant: TenantDto | null;
  isInitialized: boolean;
  setSession: (payload: {
    accessToken: string;
    user: UserDto;
    tenant?: TenantDto | null;
  }) => void;
  setUser: (user: UserDto) => void;
  setTenant: (tenant: TenantDto) => void;
  clearSession: () => void;
  setInitialized: (initialized: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  tenant: null,
  isInitialized: false,
  setSession: ({ accessToken, user, tenant }) => {
    try {
      if (!window.localStorage.getItem(SESSION_STARTED_KEY)) {
        window.localStorage.setItem(SESSION_STARTED_KEY, String(Date.now()));
      }
    } catch {
      // Ignore storage errors
    }
    set((state) => ({
      accessToken,
      user,
      tenant: tenant !== undefined ? tenant : state.tenant,
      isInitialized: true,
    }));
  },
  setUser: (user) => set({ user }),
  setTenant: (tenant) => set({ tenant }),
  clearSession: () => {
    try {
      window.localStorage.removeItem(SESSION_STARTED_KEY);
    } catch {
      // Ignore storage errors
    }
    set({
      accessToken: null,
      user: null,
      tenant: null,
      isInitialized: true,
    });
  },
  setInitialized: (isInitialized) => set({ isInitialized }),
}));
