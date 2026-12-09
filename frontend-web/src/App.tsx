import React, { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ShieldAlert, ArrowLeft, Play } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { apiService } from './services/api';
import { RolNombre } from './types/api';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';

const ROLES_AUTORIZADOS_WEB: RolNombre[] = [
  'COORDINADOR_UTP',
  'DOCENTE',
  'DOCENTE_UTP',
];

function esRolWebAutorizado(rol: RolNombre | string | undefined): boolean {
  if (!rol) return false;
  const rolLimpio = rol.toString().trim().toUpperCase() as RolNombre;
  return ROLES_AUTORIZADOS_WEB.includes(rolLimpio);
}

function ProtectedWebRoute({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (!esRolWebAutorizado(session.rol_activo)) {
    return <Navigate to="/acceso-denegado" replace />;
  }

  return <>{children}</>;
}

function AccesoDenegadoCP08() {
  const { session, logout } = useAuth();
  const [resultadoPrueba, setResultadoPrueba] = useState<string | null>(null);
  const [probando, setProbando] = useState(false);

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (esRolWebAutorizado(session.rol_activo)) {
    return <Navigate to="/" replace />;
  }

  const probarBloqueoBackend = async () => {
    setProbando(true);
    setResultadoPrueba(null);
    try {
      await apiService.crearCurso({
        nivel_basico: 4,
        letra_paralelo: 'A',
        anio_lectivo: 2026,
      });
      setResultadoPrueba('Advertencia: la petición no fue bloqueada.');
    } catch (err) {
      setResultadoPrueba(
        err instanceof Error ? err.message : 'Bloqueado por política RBAC (403).'
      );
    } finally {
      setProbando(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-lg border border-rose-200 p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-rose-100 text-rose-700 rounded-xl">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Acceso Restringido al Portal Web (CP-08)
            </h1>
            <p className="text-xs text-slate-500">
              Rol activo: <strong>{session.rol_activo}</strong> · Usuario:{' '}
              {session.nombre_visible}
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed">
          Este portal está reservado para los roles <strong>COORDINADOR_UTP</strong> y{' '}
          <strong>DOCENTE</strong>. Los perfiles de <strong>ESTUDIANTE</strong> y{' '}
          <strong>APODERADO</strong> operan en la aplicación móvil.
        </p>

        {resultadoPrueba && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-mono">
            {resultadoPrueba}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={probando}
            onClick={probarBloqueoBackend}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <Play className="w-3.5 h-3.5" />
            {probando ? 'Probando...' : 'Probar bloqueo 403 en API'}
          </button>

          <button
            type="button"
            onClick={() => {
              setResultadoPrueba(null);
              logout();
            }}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Volver a Iniciar Sesión
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { session } = useAuth();
  const destinoAutenticado = session
    ? esRolWebAutorizado(session.rol_activo)
      ? '/'
      : '/acceso-denegado'
    : '/login';

  return (
    <Routes>
      <Route
        path="/login"
        element={
          session ? <Navigate to={destinoAutenticado} replace /> : <LoginPage />
        }
      />
      <Route path="/acceso-denegado" element={<AccesoDenegadoCP08 />} />
      <Route
        path="/"
        element={
          <ProtectedWebRoute>
            <DashboardPage />
          </ProtectedWebRoute>
        }
      />
      <Route path="*" element={<Navigate to={destinoAutenticado} replace />} />
    </Routes>
  );
}