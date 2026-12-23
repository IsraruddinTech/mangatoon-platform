import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, setSessionToken } from '../lib/api';
import type { AuthUser } from '../types/comic';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  hasAdmin: boolean;
  requiresSetupToken: boolean;
  smtpConfigured: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (
    name: string,
    email: string,
    password: string,
    confirmPassword: string,
  ) => Promise<AuthUser>;
  setupAdmin: (payload: {
    name: string;
    email: string;
    password: string;
    confirmPassword: string;
    setupToken?: string;
  }) => Promise<AuthUser>;
  changePassword: (payload: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<string>;
  forgotPassword: (email: string) => Promise<{ smtpConfigured: boolean; message: string }>;
  resetPassword: (payload: {
    token: string;
    password: string;
    confirmPassword: string;
  }) => Promise<string>;
  logout: () => Promise<void>;
  refreshAuthStatus: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasAdmin, setHasAdmin] = useState(true);
  const [requiresSetupToken, setRequiresSetupToken] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await apiRequest<{
        hasAdmin: boolean;
        requiresSetupToken: boolean;
        smtpConfigured: boolean;
      }>('/api/auth/status');
      setHasAdmin(status.hasAdmin);
      setRequiresSetupToken(status.requiresSetupToken);
      setSmtpConfigured(Boolean(status.smtpConfigured));
    } catch {
      // Ignore transient status fetch failure
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiRequest<{ user: AuthUser | null; token?: string | null }>(
        '/api/auth/session',
      );
      if (res.user) {
        if (res.token) setSessionToken(res.token);
        setUser(res.user);
      } else {
        setSessionToken(null);
        setUser(null);
      }
    } catch {
      // Ignore transient session fetch failure
    }
  }, []);

  useEffect(() => {
    let active = true;
    refreshAuthStatus();

    const restoreSession = async () => {
      try {
        const res = await apiRequest<{ user: AuthUser | null; token?: string | null }>(
          '/api/auth/session',
        );
        if (active && res.user) {
          if (res.token) setSessionToken(res.token);
          setUser(res.user);
        }
      } catch {
        // Ignore transient network error
      } finally {
        if (active) setLoading(false);
      }
    };

    restoreSession();

    return () => {
      active = false;
    };
  }, [refreshAuthStatus]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setSessionToken(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string, confirmPassword: string) => {
      const data = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, confirmPassword }),
      });
      setSessionToken(data.token);
      setUser(data.user);
      return data.user;
    },
    [],
  );

  const setupAdmin = useCallback(
    async (payload: {
      name: string;
      email: string;
      password: string;
      confirmPassword: string;
      setupToken?: string;
    }) => {
      const data = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/admin-setup', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSessionToken(data.token);
      setUser(data.user);
      setHasAdmin(true);
      setRequiresSetupToken(false);
      return data.user;
    },
    [],
  );

  const changePassword = useCallback(
    async (payload: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }) => {
      const data = await apiRequest<{ message: string; token: string; user: AuthUser }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      setSessionToken(data.token);
      setUser(data.user);
      return data.message;
    },
    [],
  );

  const forgotPassword = useCallback(async (email: string) => {
    const data = await apiRequest<{ smtpConfigured: boolean; message: string }>(
      '/api/auth/forgot-password',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      },
    );
    return data;
  }, []);

  const resetPassword = useCallback(
    async (payload: { token: string; password: string; confirmPassword: string }) => {
      const data = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSessionToken(null);
      setUser(null);
      return data.message;
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network error during logout
    }
    setSessionToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        hasAdmin,
        requiresSetupToken,
        smtpConfigured,
        login,
        register,
        setupAdmin,
        changePassword,
        forgotPassword,
        resetPassword,
        logout,
        refreshAuthStatus,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
