import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, signInWithGoogle, signOutFirebase } from '../lib/firebase';
import { apiRequest, getSessionToken, setSessionToken } from '../lib/api';
import type { AuthUser } from '../types/comic';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  hasAdmin: boolean;
  requiresPasscode: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (name: string, email: string, password: string) => Promise<AuthUser>;
  setupAdmin: (payload: {
    name: string;
    email: string;
    password: string;
    passcode?: string;
  }) => Promise<AuthUser>;
  loginWithGoogle: () => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshAuthStatus: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasAdmin, setHasAdmin] = useState(true);
  const [requiresPasscode, setRequiresPasscode] = useState(false);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await apiRequest<{ hasAdmin: boolean; requiresPasscode: boolean }>(
        '/api/auth/status',
      );
      setHasAdmin(status.hasAdmin);
      setRequiresPasscode(status.requiresPasscode);
    } catch {
      // Ignore transient status fetch failure
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiRequest<{ user: AuthUser | null }>('/api/auth/session');
      if (res.user) {
        setUser(res.user);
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
          setLoading(false);
          return;
        }
      } catch {
        // Ignore transient network error
      }
      if (active) setLoading(false);
    };

    restoreSession();

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (getSessionToken()) {
        if (active) setLoading(false);
        return;
      }
      if (fbUser) {
        try {
          const data = await apiRequest<{ user: AuthUser }>('/api/auth/firebase-sync', {
            method: 'POST',
          });
          if (active) setUser(data.user);
        } catch {
          if (active) setUser(null);
        }
      }
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      unsubscribe();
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

  const register = useCallback(async (name: string, email: string, password: string) => {
    const data = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    });
    setSessionToken(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const setupAdmin = useCallback(
    async (payload: { name: string; email: string; password: string; passcode?: string }) => {
      const data = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/admin-setup', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSessionToken(data.token);
      setUser(data.user);
      setHasAdmin(true);
      return data.user;
    },
    [],
  );

  const loginWithGoogle = useCallback(async () => {
    setSessionToken(null);
    await signInWithGoogle();
    const data = await apiRequest<{ user: AuthUser }>('/api/auth/firebase-sync', {
      method: 'POST',
    });
    setUser(data.user);
    await refreshAuthStatus();
    return data.user;
  }, [refreshAuthStatus]);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network error during logout
    }
    setSessionToken(null);
    setUser(null);
    if (auth.currentUser) {
      await signOutFirebase();
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        hasAdmin,
        requiresPasscode,
        login,
        register,
        setupAdmin,
        loginWithGoogle,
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
