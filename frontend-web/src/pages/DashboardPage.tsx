import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Users,
  Megaphone,
  FileUp,
  BarChart3,
  UserPlus,
  LogOut,
  GraduationCap,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiService, USE_MOCK } from '../services/api';
import {
  AsignaturaOut,
  ComunicadoOut,
  CursoOut,
  DocumentoCurricularOut,
  MatriculaVinculoOut,
  UsuarioResumen,
} from '../types/api';
import AcademicModules from '../components/AcademicModules';
import RagAndMetricsModules from '../components/RagAndMetricsModules';
import UtpDashboard from '../components/UtpDashboard';

type TabKey = 'cursos' | 'matriculas' | 'comunicados' | 'guias' | 'metricas' | 'utp';

export default function DashboardPage() {
  const { session, esCoordinadorUTP, logout } = useAuth();
  const [tab, setTab] = useState<TabKey>(esCoordinadorUTP ? 'utp' : 'cursos');

  const [cursos, setCursos] = useState<CursoOut[]>([]);
  const [asignaturas, setAsignaturas] = useState<AsignaturaOut[]>([]);
  const [estudiantes, setEstudiantes] = useState<UsuarioResumen[]>([]);
  const [apoderados, setApoderados] = useState<UsuarioResumen[]>([]);
  const [matriculas, setMatriculas] = useState<MatriculaVinculoOut[]>([]);
  const [comunicados, setComunicados] = useState<ComunicadoOut[]>([]);
  const [documentos, setDocumentos] = useState<DocumentoCurricularOut[]>([]);

  const [cargando, setCargando] = useState<boolean>(false);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);

  const cargarTodo = useCallback(async () => {
    setCargando(true);
    setErrorCarga(null);

    try {
      const [resCursos, resAsignaturas, resMatriculas, resComunicados, resDocs] =
        await Promise.allSettled([
          apiService.listarCursos(),
          apiService.listarAsignaturas(),
          apiService.listarMatriculas(),
          apiService.listarComunicados(),
          apiService.listarDocumentos(),
        ]);

      const errores: string[] = [];

      if (resCursos.status === 'fulfilled') {
        setCursos(resCursos.value);
      } else {
        errores.push(`Cursos: ${resCursos.reason?.message || 'Error al cargar'}`);
      }

      if (resAsignaturas.status === 'fulfilled') {
        setAsignaturas(resAsignaturas.value);
      } else {
        errores.push(`Asignaturas: ${resAsignaturas.reason?.message || 'Error al cargar'}`);
      }

      if (resMatriculas.status === 'fulfilled') {
        setMatriculas(
          resMatriculas.value.map((m) => ({
            matricula_id: m.matricula_id,
            curso_id: m.curso_id,
            estudiante_id: m.estudiante_id,
            apoderado_id: '',
            parentesco: 'Apoderado Titular',
          }))
        );
      } else {
        errores.push(`Matrículas: ${resMatriculas.reason?.message || 'Error al cargar'}`);
      }

      if (resComunicados.status === 'fulfilled') {
        setComunicados(resComunicados.value);
      } else {
        errores.push(`Comunicados: ${resComunicados.reason?.message || 'Error al cargar'}`);
      }

      if (resDocs.status === 'fulfilled') {
        setDocumentos(resDocs.value);
      } else {
        errores.push(`Documentos: ${resDocs.reason?.message || 'Error al cargar'}`);
      }

      if (USE_MOCK && 'listarUsuariosPorRol' in apiService) {
        const mockApi = apiService as typeof apiService & {
          listarUsuariosPorRol: (rol: 'ESTUDIANTE' | 'APODERADO') => Promise<UsuarioResumen[]>;
        };
        const [resEst, resApo] = await Promise.allSettled([
          mockApi.listarUsuariosPorRol('ESTUDIANTE'),
          mockApi.listarUsuariosPorRol('APODERADO'),
        ]);
        if (resEst.status === 'fulfilled') setEstudiantes(resEst.value);
        if (resApo.status === 'fulfilled') setApoderados(resApo.value);
      }

      if (errores.length > 0) {
        setErrorCarga(errores.join(' · '));
      }
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargarTodo();
  }, [cargarTodo]);

  const navItems: { key: TabKey; label: string; icon: typeof BookOpen; soloUTP?: boolean }[] = [
    { key: 'utp', label: 'Dashboard UTP', icon: UserPlus, soloUTP: true },
    { key: 'cursos', label: 'Cursos y Asignaturas', icon: BookOpen },
    { key: 'matriculas', label: 'Matrículas y Vínculos', icon: Users },
    { key: 'comunicados', label: 'Comunicados', icon: Megaphone },
    { key: 'guias', label: 'Guías PDF (RAG)', icon: FileUp },
    { key: 'metricas', label: 'Métricas KPI-03', icon: BarChart3 },
  ];

  const itemsVisibles = navItems.filter((item) => !item.soloUTP || esCoordinadorUTP);

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-100">
      {/* Barra Lateral */}
      <aside className="w-full md:w-64 bg-slate-900 text-white flex flex-col shrink-0">
        <div className="p-5 border-b border-slate-800 flex items-center gap-3">
          <div className="p-2 bg-indigo-600 rounded-lg">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <p className="font-bold text-sm leading-tight">EdTech IA</p>
            <p className="text-[11px] text-slate-400">
              Panel {session?.rol_activo ?? 'DOCENTE'}
            </p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {itemsVisibles.map((item) => {
            const Icon = item.icon;
            const activo = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                  activo
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="text-xs">
            <p className="font-semibold text-white truncate">{session?.nombre_visible}</p>
            <p className="text-slate-400">Rol: {session?.rol_activo}</p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="w-full py-2 px-3 bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> Cerrar Sesión
          </button>
        </div>
      </aside>

      {/* Contenido Principal */}
      <main className="flex-1 p-5 md:p-8 overflow-y-auto">
        <header className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              {itemsVisibles.find((i) => i.key === tab)?.label}
            </h1>
            <p className="text-xs text-slate-500">
              Gestión curricular y monitoreo pedagógico — Enseñanza Básica Chile
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cargarTodo}
              disabled={cargando}
              className="px-3 py-1 rounded-full text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 flex items-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${cargando ? 'animate-spin' : ''}`} />
              {cargando ? 'Actualizando...' : 'Refrescar'}
            </button>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold border ${
                USE_MOCK
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-300'
              }`}
            >
              {USE_MOCK ? 'MODO SIMULADO (MOCK)' : 'CONECTADO A FASTAPI'}
            </span>
          </div>
        </header>

        {errorCarga && (
          <div className="mb-5 p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Aviso al sincronizar datos con la API</p>
              <p className="mt-0.5">{errorCarga}</p>
            </div>
          </div>
        )}

        {tab === 'utp' && esCoordinadorUTP && (
          <UtpDashboard
            cursos={cursos}
            asignaturas={asignaturas}
            documentos={documentos}
            onRefresh={cargarTodo}
          />
        )}

        {(tab === 'cursos' || tab === 'matriculas' || tab === 'comunicados') && (
          <AcademicModules
            vista={tab}
            cursos={cursos}
            asignaturas={asignaturas}
            estudiantes={estudiantes}
            apoderados={apoderados}
            matriculas={matriculas}
            comunicados={comunicados}
            soloLectura={esCoordinadorUTP}
            onRefresh={cargarTodo}
          />
        )}

        {(tab === 'guias' || tab === 'metricas') && (
          <RagAndMetricsModules
            vista={tab}
            cursos={cursos}
            asignaturas={asignaturas}
            documentos={documentos}
            onRefresh={cargarTodo}
          />
        )}
      </main>
    </div>
  );
}