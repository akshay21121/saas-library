import type { AuthUser } from '@librarypilot/shared';
import { create } from 'zustand';

interface AuthState {
  accessToken: string | null;
  user: AuthUser | null;
  isBootstrapping: boolean;
  setAuth: (accessToken: string, user: AuthUser) => void;
  clearAuth: () => void;
  setBootstrapping: (value: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  isBootstrapping: true,
  setAuth: (accessToken, user) => set({ accessToken, user, isBootstrapping: false }),
  clearAuth: () => set({ accessToken: null, user: null, isBootstrapping: false }),
  setBootstrapping: (value) => set({ isBootstrapping: value }),
}));
