import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { RolNombre, TokenResponse, UsuarioRegistroPublico } from '../types/api';
import {
  apiService,
  clearAuthSession,
  saveAuthSession,
  setOnUnauthorizedHandler,
} from '../services/api';

const STORAGE_KEY = 'edtech_session';

interface AuthContextValue {
  session: TokenResponse | null;
  loading: boolean;
  esCoordinadorUTP: boolean;
  esDocente: boolean;
  tieneAccesoPortalWeb: boolean;
  login: (email: string, password: string) => Promise<TokenResponse>;
  register: (datos: UsuarioRegistroPublico) => Promise<TokenResponse>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function isJwtExpired(token: string | null | undefined): boolean {
  if (!token) return true;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    if (typeof payload.exp !== 'number') return false;
    const ahoraSegundos = Math.floor(Date.now() / 1000);
    return payload.exp <= ahoraSegundos;
  } catch {
    return true;
  }
}

function readInitialSession(): TokenResponse | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as TokenResponse;
    if (!parsed?.access_token || isJwtExpired(parsed.access_token)) {
      clearAuthSession();
      return null;
    }
    return parsed;
  } catch {
    clearAuthSession();
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<TokenResponse | null>(() => readInitialSession());
  const [loading, setLoading] = useState<boolean>(false);

  const persistSession = useCallback((data: TokenResponse) => {
    saveAuthSession(data.access_token, data);
    setSession(data);
  }, []);

  const logout = useCallback(() => {
    clearAuthSession();
    setSession(null);
  }, []);

  useEffect(() => {
    setOnUnauthorizedHandler(() => {
      logout();
    });
    return () => {
      setOnUnauthorizedHandler(null);
    };
  }, [logout]);

  useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        setSession(readInitialSession());
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  useEffect(() => {
    if (!session?.access_token) return;
    const timer = window.setInterval(() => {
      if (isJwtExpired(session.access_token)) {
        logout();
      }
    }, 60000);
    return () => window.clearInterval(timer);
  }, [session, logout]);

  const login = useCallback(
    async (email: string, password: string): Promise<TokenResponse> => {
      setLoading(true);
      try {
        const res = await apiService.login(email, password);
        persistSession(res);
        return res;
      } finally {
        setLoading(false);
      }
    },
    [persistSession]
  );

  const register = useCallback(
    async (datos: UsuarioRegistroPublico): Promise<TokenResponse> => {
      setLoading(true);
      try {
        const res = await apiService.register(datos);
        persistSession(res);
        return res;
      } finally {
        setLoading(false);
      }
    },
    [persistSession]
  );

  const rolNormalizado = (session?.rol_activo ?? '').toString().trim().toUpperCase() as
    | RolNombre
    | '';
  const esCoordinadorUTP = rolNormalizado === 'COORDINADOR_UTP';
  const esDocente = rolNormalizado === 'DOCENTE' || rolNormalizado === 'DOCENTE_UTP';
  const tieneAccesoPortalWeb = esCoordinadorUTP || esDocente;

  return (
    <AuthContext.Provider
      value={{
        session,
        loading,
        esCoordinadorUTP,
        esDocente,
        tieneAccesoPortalWeb,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe utilizarse dentro de AuthProvider');
  return ctx;
}