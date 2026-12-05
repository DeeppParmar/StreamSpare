'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiFetch, setAccessToken } from './api';

export type Role =
  | 'viewer'
  | 'content_editor'
  | 'media_ops_engineer'
  | 'subscription_support'
  | 'administrator';

export const ROLE_LABELS: Record<Role, string> = {
  viewer: 'Viewer',
  content_editor: 'Content Editor',
  media_ops_engineer: 'Media Ops Engineer',
  subscription_support: 'Subscription Support',
  administrator: 'Administrator',
};

export const ROLE_HOME: Record<Role, string> = {
  viewer: '/browse',
  content_editor: '/studio',
  media_ops_engineer: '/ops',
  subscription_support: '/support',
  administrator: '/admin',
};

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (email: string, fullName: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, retry: 1 } },
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{ user: AuthUser }>('/api/v1/me');
        if (active) setUser(res.user);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ accessToken: string; user: AuthUser }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAccessToken(res.accessToken);
    setUser(res.user);
    queryClient.clear();
    return res.user;
  }, []);

  const register = useCallback(async (email: string, fullName: string, password: string) => {
    const res = await apiFetch<{ accessToken: string; user: AuthUser }>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, fullName, password }),
    });
    setAccessToken(res.accessToken);
    setUser(res.user);
    queryClient.clear();
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } catch {}
    setAccessToken(null);
    setUser(null);
    queryClient.clear();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{ user, loading, login, register, logout }}>
        {children}
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
