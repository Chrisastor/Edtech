import React, { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ShieldAlert, ArrowLeft, Play } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { apiService } from './services/api';
import { RolNombre } from './types/api';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import FamiliaWorkspacePage from './pages/FamiliaWorkspacePage';

const ROLES_AUTORIZADOS_DOCENTE: RolNombre[] = [
  'COORDINADOR_UTP',
  'DOCENTE',
  'DOCENTE_UTP',
];

const ROLES_FAMILIA: RolNombre[] = ['ESTUDIANTE', 'APODERADO'];

function normalizarRol(rol: RolNombre | string | undefined): RolNombre | '' {
  if (!rol) return '';
  return rol.toString().trim().toUpperCase() as RolNombre;
}

function esRolDocenteOUTP(rol: RolNombre | string | undefined): boolean {
  const rolLimpio = normalizarRol(rol);
  return rolLimpio !== '' && ROLES_AUTORIZADOS_DOCENTE.includes(rolLimpio);
}

function esRolFamilia(rol: RolNombre | string | undefined): boolean {
  const rolLimpio = normalizarRol(rol);
  return rolLimpio !== '' && ROLES_FAMILIA.includes(rolLimpio);
}

function destinoPorRol(rol: RolNombre | string | undefined): string {
  if (esRolDocenteOUTP(rol)) return '/dashboard';
  if (esRolFamilia(rol)) return '/aula';
  return '/login';
}

function ProtectedDocenteRoute({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();

  if (!session) {
    return <Navigate replace to="/login" />;
  }

  if (!esRolDocenteOUTP(session.rol_activo)) {
    return <Navigate replace to="/acceso-denegado" />;
  }

  return <>{children}</>;
}

function ProtectedFamiliaRoute({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();

  if (!session) {
    return <Navigate replace to="/login" />;
  }

  if (!esRolFamilia(session.rol_activo)) {
    return <Navigate replace to="/dashboard" />;
  }

  return <>{children}</>;
}

function AccesoDenegadoCP08() {
  const { session, logout } = useAuth();
  const [resultadoPrueba, setResultadoPrueba] = useState<string | null>(null);
  const [probando, setProbando] = useState(false);

  if (!session) {
    return <Navigate replace to="/login" />;
  }

  if (esRolDocenteOUTP(session.rol_activo)) {
    return <Navigate replace to="/dashboard" />;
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
              Acceso Restringido al Panel Docente (CP-08)
            </h1>
            <p className="text-xs text-slate-500">
              Rol activo: <strong>{session.rol_activo}</strong> · Usuario:{' '}
              {session.nombre_visible}
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed">
          El módulo de gestión curricular está reservado para los roles{' '}
          <strong>COORDINADOR_UTP</strong> y <strong>DOCENTE</strong>. Como{' '}
          <strong>{session.rol_activo}</strong> puedes trabajar en tu{' '}
          <strong>Aula Digital</strong> en este PC o en la aplicación móvil.
        </p>

        {resultadoPrueba && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-mono">
            {resultadoPrueba}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a
            href="/aula"
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold transition"
          >
            Ir a mi Aula Digital
          </a>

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
            <ArrowLeft className="w-3.5 h-3.5" /> Cerrar Sesión
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { session } = useAuth();
  const destinoAutenticado = session ? destinoPorRol(session.rol_activo) : '/login';

  return (
    <Routes>
      <Route
        path="/login"
        element={
          session ? <Navigate replace to={destinoAutenticado} /> : <LoginPage />
        }
      />
      <Route path="/acceso-denegado" element={<AccesoDenegadoCP08 />} />
      <Route
        path="/dashboard"
        element={
          <ProtectedDocenteRoute>
            <DashboardPage />
          </ProtectedDocenteRoute>
        }
      />
      <Route
        path="/aula"
        element={
          <ProtectedFamiliaRoute>
            <FamiliaWorkspacePage />
          </ProtectedFamiliaRoute>
        }
      />
      <Route path="/" element={<Navigate replace to={destinoAutenticado} />} />
      <Route path="*" element={<Navigate replace to={destinoAutenticado} />} />
    </Routes>
  );
}