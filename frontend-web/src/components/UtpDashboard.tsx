import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  UserPlus,
  BookOpen,
  FileText,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Search,
} from 'lucide-react';
import {
  AsignaturaOut,
  CursoOut,
  DocumentoCurricularOut,
  MetricasCursoResponse,
} from '../types/api';
import { apiService } from '../services/api';

interface UtpDashboardProps {
  cursos: CursoOut[];
  asignaturas: AsignaturaOut[];
  documentos: DocumentoCurricularOut[];
  onRefresh: () => Promise<void>;
}

export default function UtpDashboard({
  cursos,
  asignaturas,
  documentos,
  onRefresh,
}: UtpDashboardProps) {
  const [cursoSeleccionado, setCursoSeleccionado] = useState<string>(
    cursos[0]?.curso_id || ''
  );
  const [metricas, setMetricas] = useState<MetricasCursoResponse | null>(null);
  const [cargandoMetricas, setCargandoMetricas] = useState<boolean>(false);
  const [errorMetricas, setErrorMetricas] = useState<string | null>(null);
  const [filtroTopico, setFiltroTopico] = useState<string>('');

  // Formulario de provisión de cuenta DOCENTE
  const [nombreDocente, setNombreDocente] = useState<string>('');
  const [emailDocente, setEmailDocente] = useState<string>('');
  const [passwordDocente, setPasswordDocente] = useState<string>('');
  const [creandoDocente, setCreandoDocente] = useState<boolean>(false);
  const [mensajeDocente, setMensajeDocente] = useState<string | null>(null);
  const [errorDocente, setErrorDocente] = useState<string | null>(null);

  useEffect(() => {
    if (cursos.length === 0) {
      setCursoSeleccionado('');
      setMetricas(null);
      return;
    }
    if (!cursos.some((c) => c.curso_id === cursoSeleccionado)) {
      setCursoSeleccionado(cursos[0].curso_id);
    }
  }, [cursos, cursoSeleccionado]);

  useEffect(() => {
    if (!cursoSeleccionado) {
      setMetricas(null);
      setErrorMetricas(null);
      return;
    }

    let cancelado = false;
    setCargandoMetricas(true);
    setErrorMetricas(null);

    apiService
      .obtenerMetricasCurso(cursoSeleccionado)
      .then((data) => {
        if (!cancelado) setMetricas(data);
      })
      .catch((err) => {
        if (!cancelado) {
          setMetricas(null);
          setErrorMetricas(
            err instanceof Error
              ? err.message
              : 'No se pudieron cargar las métricas del curso.'
          );
        }
      })
      .finally(() => {
        if (!cancelado) setCargandoMetricas(false);
      });

    return () => {
      cancelado = true;
    };
  }, [cursoSeleccionado]);

  const guiasRagActivas = useMemo(
    () => documentos.filter((d) => d.activo_rag).length,
    [documentos]
  );

  const resumenPorCurso = useMemo(() => {
    return cursos.map((curso) => {
      const asigsCurso = asignaturas.filter((a) => a.curso_id === curso.curso_id);
      const idsAsigs = new Set(asigsCurso.map((a) => a.asignatura_id));
      const docsCurso = documentos.filter((d) => idsAsigs.has(d.asignatura_id));
      const docsActivos = docsCurso.filter((d) => d.activo_rag).length;

      return {
        curso,
        totalAsignaturas: asigsCurso.length,
        totalGuias: docsCurso.length,
        guiasActivas: docsActivos,
      };
    });
  }, [cursos, asignaturas, documentos]);

  const topicosOrdenados: Array<[string, number]> = useMemo(() => {
    if (!metricas?.objetivos_aprendizaje_mas_consultados) return [];
    const termino = filtroTopico.trim().toLowerCase();

    return Object.entries(metricas.objetivos_aprendizaje_mas_consultados)
      .map(([topico, cantidad]): [string, number] => [topico, Number(cantidad) || 0])
      .filter(([topico]) => (!termino ? true : topico.toLowerCase().includes(termino)))
      .sort((a, b) => b[1] - a[1]);
  }, [metricas, filtroTopico]);

  const maxConsulta = Math.max(...topicosOrdenados.map(([, v]) => v), 1);

  const handleCrearDocente = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensajeDocente(null);
    setErrorDocente(null);

    const nombreLimpio = nombreDocente.trim();
    const correoLimpio = emailDocente.trim().toLowerCase();

    if (!nombreLimpio) {
      setErrorDocente('Debes ingresar el nombre visible del docente.');
      return;
    }

    setCreandoDocente(true);
    try {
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
      await onRefresh();
    } catch (err) {
      setErrorDocente(
        err instanceof Error ? err.message : 'Error al registrar la cuenta docente.'
      );
    } finally {
      setCreandoDocente(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Tarjetas de resumen institucional UTP */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">
              Cursos Registrados
            </span>
            <BookOpen className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2">{cursos.length}</p>
          <p className="text-xs text-slate-500 mt-1">1° a 6° Básico (MINEDUC)</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">
              Asignaturas Activas
            </span>
            <BookOpen className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2">{asignaturas.length}</p>
          <p className="text-xs text-slate-500 mt-1">Vinculadas a cursos básicos</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">
              Guías RAG Activas
            </span>
            <FileText className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2">
            {guiasRagActivas}{' '}
            <span className="text-base font-medium text-slate-400">/ {documentos.length}</span>
          </p>
          <p className="text-xs text-slate-500 mt-1">Indexadas en pgvector (768-d)</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">
              KPI-03 Curso Actual
            </span>
            <BarChart3 className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-3xl font-bold text-indigo-700 mt-2">
            {metricas ? `${metricas.kpi_03_tasa_precision_rag_porcentaje}%` : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-1">Precisión contextual RAG</p>
        </div>
      </div>

      {/* Analítica RAG por curso + Provisión de Docentes */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Panel Analítico RAG */}
        <section className="xl:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-indigo-600" />
                Monitoreo de Uso y Rendimiento RAG por Curso
              </h2>
              <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                Métricas agregadas y anonimizadas (sin datos personales de estudiantes).
              </p>
            </div>

            <select
              value={cursoSeleccionado}
              onChange={(e) => setCursoSeleccionado(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-medium"
            >
              {cursos.map((c) => (
                <option key={c.curso_id} value={c.curso_id}>
                  {c.nivel_basico}° Básico {c.letra_paralelo} ({c.anio_lectivo})
                </option>
              ))}
            </select>
          </div>

          {errorMetricas && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMetricas}</span>
            </div>
          )}

          {cargandoMetricas && (
            <p className="text-sm text-slate-500">Cargando métricas del curso...</p>
          )}

          {metricas && !cargandoMetricas && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">
                    Total Interacciones
                  </p>
                  <p className="text-2xl font-bold text-slate-900 mt-1">
                    {metricas.total_interacciones_procesadas}
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                  <p className="text-[11px] font-semibold uppercase text-emerald-700">
                    Aprobadas (APROBADO)
                  </p>
                  <p className="text-2xl font-bold text-emerald-800 mt-1">
                    {metricas.consultas_contextualizadas_exitosas}
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200">
                  <p className="text-[11px] font-semibold uppercase text-indigo-700">
                    Tasa Precisión KPI-03
                  </p>
                  <p className="text-2xl font-bold text-indigo-800 mt-1">
                    {metricas.kpi_03_tasa_precision_rag_porcentaje}%
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-800">
                    Desglose por Objetivo de Aprendizaje (OA) y Guardrails
                  </h3>
                  <div className="relative w-full sm:w-60">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={filtroTopico}
                      onChange={(e) => setFiltroTopico(e.target.value)}
                      placeholder="Filtrar OA o guardrail..."
                      className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>

                {topicosOrdenados.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                    No hay registros de consultas o tópicos que coincidan con el filtro actual.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {topicosOrdenados.map(([topico, cantidad]) => {
                      const esContencion =
                        topico.includes('GUARDRAIL') || topico.includes('FUERA_DE_CONTEXTO');
                      const porcentajeBarra = Math.round((cantidad / maxConsulta) * 100);

                      return (
                        <div key={topico}>
                          <div className="flex justify-between text-xs font-medium mb-1">
                            <span
                              className={
                                esContencion
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-700'
                              }
                            >
                              {topico}
                            </span>
                            <span className="text-slate-600">{cantidad} consultas</span>
                          </div>
                          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              style={{ width: `${porcentajeBarra}%` }}
                              className={`h-full rounded-full ${
                                esContencion ? 'bg-amber-500' : 'bg-indigo-600'
                              }`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        {/* Provisión de Cuentas DOCENTE */}
        <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 h-fit">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-indigo-600" />
              Provisión de Docentes
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Crea cuentas con rol <strong>DOCENTE</strong> mediante <code>/auth/docentes</code>.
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

          <form onSubmit={handleCrearDocente} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nombre visible
              </label>
              <input
                type="text"
                required
                value={nombreDocente}
                onChange={(e) => setNombreDocente(e.target.value)}
                placeholder="Ej: Prof. Javiera Soto"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Correo electrónico
              </label>
              <input
                type="email"
                required
                value={emailDocente}
                onChange={(e) => setEmailDocente(e.target.value)}
                placeholder="javiera.soto@colegio.cl"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Contraseña inicial (mín. 8 caracteres)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={passwordDocente}
                onChange={(e) => setPasswordDocente(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={creandoDocente}
              className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-sm font-semibold transition"
            >
              {creandoDocente ? 'Registrando docente...' : 'Crear cuenta DOCENTE'}
            </button>
          </form>
        </section>
      </div>

      {/* Tabla de cobertura curricular por curso */}
      <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <h3 className="text-sm font-bold text-slate-800 uppercase mb-3">
          Cobertura Curricular y Guías RAG por Curso
        </h3>
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-2.5">Curso</th>
                <th className="px-4 py-2.5">Año Lectivo</th>
                <th className="px-4 py-2.5">Asignaturas</th>
                <th className="px-4 py-2.5">Guías RAG Activas</th>
                <th className="px-4 py-2.5">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {resumenPorCurso.map(
                ({ curso, totalAsignaturas, totalGuias, guiasActivas: activos }) => {
                  const esActivo = curso.curso_id === cursoSeleccionado;
                  return (
                    <tr
                      key={curso.curso_id}
                      className={esActivo ? 'bg-indigo-50/40' : undefined}
                    >
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {curso.nivel_basico}° Básico {curso.letra_paralelo}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{curso.anio_lectivo}</td>
                      <td className="px-4 py-2.5 text-slate-700">{totalAsignaturas}</td>
                      <td className="px-4 py-2.5">
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {activos} / {totalGuias} activas
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => setCursoSeleccionado(curso.curso_id)}
                          className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                        >
                          Ver métricas
                        </button>
                      </td>
                    </tr>
                  );
                }
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}