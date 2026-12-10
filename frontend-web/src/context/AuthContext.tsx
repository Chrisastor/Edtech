import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiService,
  clearAuthSession,
  isUtpClosedSessionExpired,
  LoginSessionResponse,
  saveAuthSession,
  setOnUnauthorizedHandler,
  UTP_CLOSED_AT_KEY,
  UTP_LAST_SEEN_KEY,
  UTP_OPEN_TABS_KEY,
} from '../services/api';

const STORAGE_KEY = 'edtech_session';

interface RegisterPayload {
  email_login: string;
  password: string;
  nombre_visible: string;
  alias_infantil?: string | null;
  nombre_rol: 'ESTUDIANTE' | 'APODERADO';
  curso_id?: string | null;
  codigo_vinculacion?: string | null;
  parentesco?: string | null;
}

interface AuthContextValue {
  session: LoginSessionResponse | null;
  loading: boolean;
  esCoordinadorUTP: boolean;
  esDocente: boolean;
  tieneAccesoPortalWeb: boolean;
  login: (email: string, password: string) => Promise<LoginSessionResponse>;
  register: (payload: RegisterPayload) => Promise<LoginSessionResponse>;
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
    return payload.exp <= Math.floor(Date.now() / 1000);
  } catch {
    return true;
  }
}

function readInitialSession(): LoginSessionResponse | null {
  try {
    if (isUtpClosedSessionExpired()) {
      clearAuthSession();
      return null;
    }
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as LoginSessionResponse;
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
  const [session, setSession] = useState<LoginSessionResponse | null>(() => readInitialSession());
  const [loading, setLoading] = useState<boolean>(false);

  const persistSession = useCallback((data: LoginSessionResponse) => {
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

  // Control exclusivo para COORDINADOR_UTP:
  // Si se cierran todas las ventanas del portal, tras 3 minutos se expira la sesión
  useEffect(() => {
    if (session?.rol_activo !== 'COORDINADOR_UTP') return;

    if (isUtpClosedSessionExpired()) {
      logout();
      return;
    }

    const registrarPestanaAbierta = () => {
      try {
        const actuales = Math.max(0, Number(localStorage.getItem(UTP_OPEN_TABS_KEY) || '0'));
        localStorage.setItem(UTP_OPEN_TABS_KEY, String(actuales + 1));
        localStorage.removeItem(UTP_CLOSED_AT_KEY);
        localStorage.setItem(UTP_LAST_SEEN_KEY, String(Date.now()));
      } catch {
        // Ignora errores de almacenamiento
      }
    };

    const registrarCierreVentana = () => {
      try {
        const actuales = Number(localStorage.getItem(UTP_OPEN_TABS_KEY) || '1');
        const restantes = Math.max(0, actuales - 1);
        localStorage.setItem(UTP_OPEN_TABS_KEY, String(restantes));
        localStorage.setItem(UTP_LAST_SEEN_KEY, String(Date.now()));
        if (restantes === 0) {
          localStorage.setItem(UTP_CLOSED_AT_KEY, String(Date.now()));
        }
      } catch {
        // Ignora errores de almacenamiento
      }
    };

    registrarPestanaAbierta();

    const heartbeat = window.setInterval(() => {
      try {
        localStorage.setItem(UTP_LAST_SEEN_KEY, String(Date.now()));
      } catch {
        // Ignora errores de almacenamiento
      }
    }, 5000);

    window.addEventListener('pagehide', registrarCierreVentana);
    window.addEventListener('beforeunload', registrarCierreVentana);

    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('pagehide', registrarCierreVentana);
      window.removeEventListener('beforeunload', registrarCierreVentana);
    };
  }, [session, logout]);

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
    async (email: string, password: string): Promise<LoginSessionResponse> => {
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
    async (payload: RegisterPayload): Promise<LoginSessionResponse> => {
      setLoading(true);
      try {
        const res = await apiService.register(payload);
        persistSession(res);
        return res;
      } finally {
        setLoading(false);
      }
    },
    [persistSession]
  );

  const rolNormalizado = (session?.rol_activo ?? '').toString().trim().toUpperCase();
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

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de un AuthProvider');
  }
  return ctx;
}