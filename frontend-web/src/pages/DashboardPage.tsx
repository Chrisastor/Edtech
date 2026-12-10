import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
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
  Search,
  Pencil,
  Trash2,
  X,
  CheckCircle2,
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

type TabKey =
  | 'cursos'
  | 'matriculas'
  | 'comunicados'
  | 'guias'
  | 'metricas'
  | 'utp'
  | 'docentes';

interface DocenteItem {
  usuario_id: string;
  email_login: string;
  nombre_visible: string;
  nombre_rol: 'DOCENTE' | 'DOCENTE_UTP';
}

export default function DashboardPage() {
  const { session, esCoordinadorUTP, logout } = useAuth();

  const [tab, setTab] = useState<TabKey>(
    esCoordinadorUTP ? 'utp' : 'cursos'
  );

  // --------------------------------------------------
  // DATOS ACADÉMICOS
  // --------------------------------------------------

  const [cursos, setCursos] = useState<CursoOut[]>([]);
  const [asignaturas, setAsignaturas] = useState<AsignaturaOut[]>([]);
  const [estudiantes, setEstudiantes] = useState<UsuarioResumen[]>([]);
  const [apoderados, setApoderados] = useState<UsuarioResumen[]>([]);
  const [matriculas, setMatriculas] = useState<MatriculaVinculoOut[]>([]);
  const [comunicados, setComunicados] = useState<ComunicadoOut[]>([]);
  const [documentos, setDocumentos] = useState<DocumentoCurricularOut[]>([]);

  const [cargando, setCargando] = useState<boolean>(false);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);

  // --------------------------------------------------
  // LISTADO Y CRUD DE DOCENTES
  // --------------------------------------------------

  const [docentes, setDocentes] = useState<DocenteItem[]>([]);
  const [cargandoDocentes, setCargandoDocentes] = useState<boolean>(false);
  const [filtroDocente, setFiltroDocente] = useState<string>('');

  const [editandoDocenteId, setEditandoDocenteId] = useState<string | null>(
    null
  );

  const [nombreDocente, setNombreDocente] = useState<string>('');
  const [emailDocente, setEmailDocente] = useState<string>('');
  const [passwordDocente, setPasswordDocente] = useState<string>('');

  const [guardandoDocente, setGuardandoDocente] = useState<boolean>(false);
  const [mensajeDocente, setMensajeDocente] = useState<string | null>(null);
  const [errorDocente, setErrorDocente] = useState<string | null>(null);

  // Cargar nómina de docentes
  const cargarDocentes = useCallback(async () => {
    setCargandoDocentes(true);
    setErrorDocente(null);

    try {
      const lista = await apiService.listarDocentes();
      setDocentes(lista);
    } catch (err) {
      setErrorDocente(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar la nómina de docentes.'
      );
    } finally {
      setCargandoDocentes(false);
    }
  }, []);

  // Cargar docentes solamente para el coordinador UTP
  useEffect(() => {
    if (esCoordinadorUTP) {
      void cargarDocentes();
    }
  }, [cargarDocentes, esCoordinadorUTP]);

  // Filtrar docentes por nombre o correo
  const docentesFiltrados = useMemo(() => {
    const q = filtroDocente.trim().toLowerCase();

    if (!q) return docentes;

    return docentes.filter(
      (d) =>
        d.nombre_visible.toLowerCase().includes(q) ||
        d.email_login.toLowerCase().includes(q)
    );
  }, [docentes, filtroDocente]);

  // Iniciar edición
  const iniciarEdicionDocente = (docente: DocenteItem) => {
    setMensajeDocente(null);
    setErrorDocente(null);

    setEditandoDocenteId(docente.usuario_id);
    setNombreDocente(docente.nombre_visible);
    setEmailDocente(docente.email_login);
    setPasswordDocente('');
  };

  // Cancelar edición
  const cancelarEdicionDocente = () => {
    setEditandoDocenteId(null);
    setNombreDocente('');
    setEmailDocente('');
    setPasswordDocente('');
  };

  // Crear o actualizar docente
  const handleGuardarDocente = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    setMensajeDocente(null);
    setErrorDocente(null);

    const nombreLimpio = nombreDocente.trim();
    const correoLimpio = emailDocente.trim().toLowerCase();

    if (!nombreLimpio) {
      setErrorDocente('Debes ingresar el nombre visible del docente.');
      return;
    }

    if (!correoLimpio) {
      setErrorDocente('Debes ingresar el correo electrónico del docente.');
      return;
    }

    if (!editandoDocenteId && passwordDocente.length < 8) {
      setErrorDocente('La contraseña inicial debe tener al menos 8 caracteres.');
      return;
    }

    setGuardandoDocente(true);

    try {
      if (editandoDocenteId) {
        const actualizado = await apiService.actualizarDocente(
          editandoDocenteId,
          {
            nombre_visible: nombreLimpio,
            email_login: correoLimpio,
            password: passwordDocente.trim() || undefined,
          }
        );

        setMensajeDocente(
          `Datos actualizados para ${actualizado.nombre_visible} (${actualizado.email_login}).`
        );

        cancelarEdicionDocente();
      } else {
        const creado = await apiService.crearDocente({
          nombre_visible: nombreLimpio,
          email_login: correoLimpio,
          password: passwordDocente,
        });

        setMensajeDocente(
          `Cuenta DOCENTE habilitada para ${creado.nombre_visible} (${correoLimpio}).`
        );

        setNombreDocente('');
        setEmailDocente('');
        setPasswordDocente('');
      }

      await cargarDocentes();
      await cargarTodo();
    } catch (err) {
      setErrorDocente(
        err instanceof Error
          ? err.message
          : 'Error al guardar la cuenta docente.'
      );
    } finally {
      setGuardandoDocente(false);
    }
  };

  // Eliminar docente
  const handleEliminarDocente = async (docente: DocenteItem) => {
    const confirmar = window.confirm(
      `¿Seguro que deseas eliminar la cuenta docente de ${docente.nombre_visible} (${docente.email_login})?`
    );

    if (!confirmar) return;

    setMensajeDocente(null);
    setErrorDocente(null);
    setGuardandoDocente(true);

    try {
      await apiService.eliminarDocente(docente.usuario_id);

      if (editandoDocenteId === docente.usuario_id) {
        cancelarEdicionDocente();
      }

      setMensajeDocente(
        `Cuenta docente de ${docente.nombre_visible} eliminada.`
      );

      await cargarDocentes();
      await cargarTodo();
    } catch (err) {
      setErrorDocente(
        err instanceof Error
          ? err.message
          : 'No se pudo eliminar el docente. Verifica si tiene cursos o asignaturas asociadas.'
      );
    } finally {
      setGuardandoDocente(false);
    }
  };

  // --------------------------------------------------
  // CARGA GENERAL DE DATOS
  // --------------------------------------------------

  const cargarTodo = useCallback(async () => {
    setCargando(true);
    setErrorCarga(null);

    try {
      const [
        resCursos,
        resAsignaturas,
        resMatriculas,
        resComunicados,
        resDocs,
        resDirectorio,
      ] = await Promise.allSettled([
        apiService.listarCursos(),
        apiService.listarAsignaturas(),
        apiService.listarMatriculas(),
        apiService.listarComunicados(),
        apiService.listarDocumentos(),
        apiService.listarDirectorioEscolar(),
      ]);

      const errores: string[] = [];

      if (resCursos.status === 'fulfilled') {
        setCursos(resCursos.value);
      } else {
        errores.push(
          `Cursos: ${resCursos.reason?.message || 'Error al cargar'}`
        );
      }

      if (resAsignaturas.status === 'fulfilled') {
        setAsignaturas(resAsignaturas.value);
      } else {
        errores.push(
          `Asignaturas: ${resAsignaturas.reason?.message || 'Error al cargar'}`
        );
      }

      if (resDirectorio.status === 'fulfilled') {
        const usuarios = resDirectorio.value;

        setEstudiantes(
          usuarios
            .filter((u) => u.nombre_rol === 'ESTUDIANTE')
            .map((u) => ({
              usuario_id: u.usuario_id,
              email_login: u.email_login,
              nombre_visible: u.nombre_visible,
              alias_infantil: u.alias_infantil,
              nombre_rol: u.nombre_rol,
              codigo_vinculacion: u.codigo_vinculacion,
            }))
        );

        setApoderados(
          usuarios
            .filter((u) => u.nombre_rol === 'APODERADO')
            .map((u) => ({
              usuario_id: u.usuario_id,
              email_login: u.email_login,
              nombre_visible: u.nombre_visible,
              alias_infantil: u.alias_infantil,
              nombre_rol: u.nombre_rol,
            }))
        );
      } else {
        errores.push(
          `Directorio: ${resDirectorio.reason?.message || 'Error al cargar'}`
        );
      }

      if (resMatriculas.status === 'fulfilled') {
        const mapaNombres = new Map<string, string>();

        if (resDirectorio.status === 'fulfilled') {
          for (const u of resDirectorio.value) {
            mapaNombres.set(
              u.usuario_id,
              u.alias_infantil
                ? `${u.nombre_visible} (${u.alias_infantil})`
                : u.nombre_visible
            );
          }
        }

        setMatriculas(
          resMatriculas.value.map((m) => ({
            matricula_id: m.matricula_id,
            curso_id: m.curso_id,
            estudiante_id: m.estudiante_id,
            estudiante_nombre: mapaNombres.get(m.estudiante_id),
            apoderado_id: m.apoderado_id,
            apoderado_nombre: m.apoderado_id
              ? mapaNombres.get(m.apoderado_id)
              : undefined,
            parentesco: m.parentesco,
          }))
        );
      } else {
        errores.push(
          `Matrículas: ${resMatriculas.reason?.message || 'Error al cargar'}`
        );
      }

      if (resComunicados.status === 'fulfilled') {
        setComunicados(resComunicados.value);
      } else {
        errores.push(
          `Comunicados: ${resComunicados.reason?.message || 'Error al cargar'}`
        );
      }

      if (resDocs.status === 'fulfilled') {
        setDocumentos(resDocs.value);
      } else {
        errores.push(
          `Documentos: ${resDocs.reason?.message || 'Error al cargar'}`
        );
      }

      if (errores.length > 0) {
        setErrorCarga(errores.join(' · '));
      }
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargarTodo();
  }, [cargarTodo]);

  // --------------------------------------------------
  // NAVEGACIÓN
  // --------------------------------------------------

  const navItems: {
    key: TabKey;
    label: string;
    icon: typeof BookOpen;
    soloUTP?: boolean;
  }[] = [
    {
      key: 'utp',
      label: 'Dashboard UTP',
      icon: UserPlus,
      soloUTP: true,
    },
    {
      key: 'docentes',
      label: 'Gestión de Docentes',
      icon: Users,
      soloUTP: true,
    },
    {
      key: 'cursos',
      label: 'Cursos y Asignaturas',
      icon: BookOpen,
    },
    {
      key: 'matriculas',
      label: 'Matrículas y Vínculos',
      icon: Users,
    },
    {
      key: 'comunicados',
      label: 'Comunicados',
      icon: Megaphone,
    },
    {
      key: 'guias',
      label: 'Guías PDF (RAG)',
      icon: FileUp,
    },
    {
      key: 'metricas',
      label: 'Métricas KPI-03',
      icon: BarChart3,
    },
  ];

  const itemsVisibles = navItems.filter(
    (item) => !item.soloUTP || esCoordinadorUTP
  );

  // --------------------------------------------------
  // RENDER
  // --------------------------------------------------

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-100">
      {/* Barra lateral */}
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
            <p className="font-semibold text-white truncate">
              {session?.nombre_visible}
            </p>
            <p className="text-slate-400">Rol: {session?.rol_activo}</p>
          </div>

          <button
            type="button"
            onClick={logout}
            className="w-full py-2 px-3 bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Cerrar Sesión
          </button>
        </div>
      </aside>

      {/* Contenido principal */}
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
              onClick={() => {
                void cargarTodo();

                if (tab === 'docentes') {
                  void cargarDocentes();
                }
              }}
              disabled={cargando || (tab === 'docentes' && cargandoDocentes)}
              className="px-3 py-1 rounded-full text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 flex items-center gap-1.5 transition"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  cargando || (tab === 'docentes' && cargandoDocentes)
                    ? 'animate-spin'
                    : ''
                }`}
              />

              {cargando || (tab === 'docentes' && cargandoDocentes)
                ? 'Actualizando...'
                : 'Refrescar'}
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

        {/* Errores de sincronización general */}
        {errorCarga && (
          <div className="mb-5 p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />

            <div>
              <p className="font-semibold">
                Aviso al sincronizar datos con la API
              </p>
              <p className="mt-0.5">{errorCarga}</p>
            </div>
          </div>
        )}

        {/* Dashboard UTP original */}
        {tab === 'utp' && esCoordinadorUTP && (
          <UtpDashboard
            cursos={cursos}
            asignaturas={asignaturas}
            documentos={documentos}
            onRefresh={cargarTodo}
          />
        )}

        {/* Gestión de docentes */}
        {tab === 'docentes' && esCoordinadorUTP && (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            {/* Formulario crear / editar */}
            <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 h-fit">
              <div>
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-indigo-600" />

                  {editandoDocenteId
                    ? 'Editar Cuenta Docente'
                    : 'Registrar Nuevo Docente'}
                </h2>

                <p className="text-xs text-slate-500 mt-0.5">
                  Gestión institucional de personal docente.
                </p>
              </div>

              {mensajeDocente && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{mensajeDocente}</span>
                </div>
              )}

              {errorDocente && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorDocente}</span>
                </div>
              )}

              <form onSubmit={handleGuardarDocente} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombre visible
                  </label>

                  <input
                    type="text"
                    required
                    value={nombreDocente}
                    onChange={(e) => setNombreDocente(e.target.value)}
                    placeholder="Ej: Prof. Camila Soto"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Correo electrónico institucional
                  </label>

                  <input
                    type="email"
                    required
                    value={emailDocente}
                    onChange={(e) => setEmailDocente(e.target.value)}
                    placeholder="profe.matematica@colegio.cl"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {editandoDocenteId
                      ? 'Nueva contraseña (dejar vacío para mantener la actual)'
                      : 'Contraseña inicial (mín. 8 caracteres)'}
                  </label>

                  <input
                    type="password"
                    required={!editandoDocenteId}
                    minLength={8}
                    value={passwordDocente}
                    onChange={(e) => setPasswordDocente(e.target.value)}
                    placeholder={
                      editandoDocenteId
                        ? '••••••••'
                        : 'Ej: DocenteMat2026!'
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={guardandoDocente}
                    className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-sm font-semibold transition"
                  >
                    {guardandoDocente
                      ? 'Guardando...'
                      : editandoDocenteId
                      ? 'Guardar Cambios'
                      : 'Crear cuenta DOCENTE'}
                  </button>

                  {editandoDocenteId && (
                    <button
                      type="button"
                      onClick={cancelarEdicionDocente}
                      disabled={guardandoDocente}
                      className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-semibold flex items-center gap-1 transition"
                    >
                      <X className="w-4 h-4" />
                      Cancelar
                    </button>
                  )}
                </div>
              </form>
            </section>

            {/* Listado de docentes */}
            <section className="xl:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <Users className="w-5 h-5 text-indigo-600" />
                    Nómina de Docentes ({docentes.length})
                  </h2>

                  <p className="text-xs text-slate-500 mt-0.5">
                    Administra las cuentas docentes habilitadas en el establecimiento.
                  </p>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />

                  <input
                    type="text"
                    value={filtroDocente}
                    onChange={(e) => setFiltroDocente(e.target.value)}
                    placeholder="Buscar por nombre o correo..."
                    className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
                    <tr>
                      <th className="px-4 py-2.5">Docente</th>
                      <th className="px-4 py-2.5">
                        Correo Institucional
                      </th>
                      <th className="px-4 py-2.5">Rol</th>
                      <th className="px-4 py-2.5 text-right">
                        Acciones
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {cargandoDocentes ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="px-4 py-4 text-xs text-slate-500"
                        >
                          Cargando nómina de docentes...
                        </td>
                      </tr>
                    ) : docentesFiltrados.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="px-4 py-4 text-xs text-slate-500"
                        >
                          No hay docentes registrados que coincidan con la búsqueda.
                        </td>
                      </tr>
                    ) : (
                      docentesFiltrados.map((d) => {
                        const enEdicion =
                          editandoDocenteId === d.usuario_id;

                        return (
                          <tr
                            key={d.usuario_id}
                            className={
                              enEdicion
                                ? 'bg-indigo-50/50'
                                : 'hover:bg-slate-50/60'
                            }
                          >
                            <td className="px-4 py-2.5 font-semibold text-slate-900">
                              {d.nombre_visible}
                            </td>

                            <td className="px-4 py-2.5 text-slate-600 font-mono text-xs">
                              {d.email_login}
                            </td>

                            <td className="px-4 py-2.5">
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                {d.nombre_rol}
                              </span>
                            </td>

                            <td className="px-4 py-2.5 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => iniciarEdicionDocente(d)}
                                  disabled={guardandoDocente}
                                  title="Editar docente"
                                  className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition disabled:opacity-50"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => void handleEliminarDocente(d)}
                                  disabled={guardandoDocente}
                                  title="Eliminar docente"
                                  className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition disabled:opacity-50"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* Módulos académicos originales */}
        {(tab === 'cursos' ||
          tab === 'matriculas' ||
          tab === 'comunicados') && (
          <AcademicModules
            vista={tab}
            cursos={cursos}
            asignaturas={asignaturas}
            estudiantes={estudiantes}
            apoderados={apoderados}
            matriculas={matriculas}
            comunicados={comunicados}
            soloLectura={false}
            onRefresh={cargarTodo}
          />
        )}

        {/* Módulos RAG y métricas originales */}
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