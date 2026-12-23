import { create } from "zustand";
import type { TenantDto, UserDto } from "@/lib/api/types";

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
  setSession: ({ accessToken, user, tenant }) =>
    set((state) => ({
      accessToken,
      user,
      tenant: tenant !== undefined ? tenant : state.tenant,
      isInitialized: true,
    })),
  setUser: (user) => set({ user }),
  setTenant: (tenant) => set({ tenant }),
  clearSession: () =>
    set({
      accessToken: null,
      user: null,
      tenant: null,
      isInitialized: true,
    }),
  setInitialized: (isInitialized) => set({ isInitialized }),
}));
