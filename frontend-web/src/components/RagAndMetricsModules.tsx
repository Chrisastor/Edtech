import React, { useEffect, useMemo, useState } from 'react';
import {
  FileUp,
  BarChart3,
  CheckCircle2,
  AlertTriangle,
  Upload,
  ShieldCheck,
  Layers,
  Pencil,
  Trash2,
  Save,
  X,
  Power,
  Search,
  RotateCcw,
} from 'lucide-react';

import {
  AsignaturaOut,
  CursoOut,
  DocumentoCurricularOut,
  MetricasCursoResponse,
} from '../types/api';

import { apiService } from '../services/api';
import { useAuth } from '../context/AuthContext';

interface Props {
  vista: 'guias' | 'metricas';
  cursos: CursoOut[];
  asignaturas: AsignaturaOut[];
  documentos: DocumentoCurricularOut[];
  onRefresh: () => Promise<void>;
}

export default function RagAndMetricsModules({
  vista,
  cursos,
  asignaturas,
  documentos,
  onRefresh,
}: Props) {
  const { esCoordinadorUTP } = useAuth();

  // Estados de carga de documentos.
  const [asignaturaId, setAsignaturaId] = useState(
    asignaturas[0]?.asignatura_id || ''
  );

  const [tituloGuia, setTituloGuia] = useState('');
  const [objetivoOa, setObjetivoOa] = useState('');
  const [activoRag, setActivoRag] = useState(true);
  const [archivoPdf, setArchivoPdf] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [subiendo, setSubiendo] = useState(false);

  const [resultadoUpload, setResultadoUpload] =
    useState<DocumentoCurricularOut | null>(null);

  const [error, setError] = useState<string | null>(null);

  // Estados de búsqueda y filtros en guías.
  const [busquedaGuia, setBusquedaGuia] = useState('');
  const [filtroCursoId, setFiltroCursoId] = useState('');
  const [filtroAsignaturaId, setFiltroAsignaturaId] = useState('');
  const [filtroEstadoRag, setFiltroEstadoRag] = useState<
    'TODAS' | 'ACTIVAS' | 'INACTIVAS'
  >('TODAS');

  // Estados del CRUD de documentos.
  const [documentoEditando, setDocumentoEditando] =
    useState<string | null>(null);

  const [tituloEdicion, setTituloEdicion] = useState('');
  const [objetivoEdicion, setObjetivoEdicion] = useState('');

  const [procesandoDocumento, setProcesandoDocumento] =
    useState<string | null>(null);

  const [mensajeDocumento, setMensajeDocumento] =
    useState<string | null>(null);

  // Estados de métricas KPI-03.
  const [cursoMetricaId, setCursoMetricaId] = useState(
    cursos[0]?.curso_id || ''
  );

  const [metricas, setMetricas] =
    useState<MetricasCursoResponse | null>(null);

  const [cargandoMetricas, setCargandoMetricas] = useState(false);

  // Mantener seleccionada una asignatura válida para subir guías.
  useEffect(() => {
    if (
      asignaturas.length > 0 &&
      !asignaturas.some((a) => a.asignatura_id === asignaturaId)
    ) {
      setAsignaturaId(asignaturas[0].asignatura_id);
    } else if (asignaturas.length === 0) {
      setAsignaturaId('');
    }
  }, [asignaturas, asignaturaId]);

  // Limpiar filtro de asignatura si cambia el curso y no corresponde.
  useEffect(() => {
    if (!filtroAsignaturaId) return;
    const asig = asignaturas.find(
      (a) => a.asignatura_id === filtroAsignaturaId
    );
    if (filtroCursoId && asig && asig.curso_id !== filtroCursoId) {
      setFiltroAsignaturaId('');
    }
  }, [filtroCursoId, filtroAsignaturaId, asignaturas]);

  // Mantener seleccionado un curso válido en métricas.
  useEffect(() => {
    if (
      cursos.length > 0 &&
      !cursos.some((c) => c.curso_id === cursoMetricaId)
    ) {
      setCursoMetricaId(cursos[0].curso_id);
    } else if (cursos.length === 0) {
      setCursoMetricaId('');
    }
  }, [cursos, cursoMetricaId]);

  // Cargar métricas del curso.
  useEffect(() => {
    if (vista !== 'metricas' || !cursoMetricaId) {
      if (vista !== 'metricas') {
        setError(null);
      }

      return;
    }

    let cancelado = false;

    setCargandoMetricas(true);
    setError(null);

    apiService
      .obtenerMetricasCurso(cursoMetricaId)
      .then((data) => {
        if (!cancelado) {
          setMetricas(data);
        }
      })
      .catch((err) => {
        if (!cancelado) {
          setMetricas(null);

          setError(
            err instanceof Error
              ? err.message
              : 'Error cargando métricas.'
          );
        }
      })
      .finally(() => {
        if (!cancelado) {
          setCargandoMetricas(false);
        }
      });

    return () => {
      cancelado = true;
    };
  }, [vista, cursoMetricaId]);

  const mapaAsignaturas = useMemo(
    () => new Map(asignaturas.map((a) => [a.asignatura_id, a])),
    [asignaturas]
  );

  const mapaCursos = useMemo(
    () => new Map(cursos.map((c) => [c.curso_id, c])),
    [cursos]
  );

  const asignaturasDisponiblesFiltro = useMemo(
    () =>
      filtroCursoId
        ? asignaturas.filter((a) => a.curso_id === filtroCursoId)
        : asignaturas,
    [asignaturas, filtroCursoId]
  );

  const documentosFiltrados = useMemo(() => {
    const q = busquedaGuia.trim().toLowerCase();

    return documentos.filter((doc) => {
      const asig = mapaAsignaturas.get(doc.asignatura_id);
      const cursoDocId = asig?.curso_id || '';

      if (filtroCursoId && cursoDocId !== filtroCursoId) {
        return false;
      }

      if (filtroAsignaturaId && doc.asignatura_id !== filtroAsignaturaId) {
        return false;
      }

      if (filtroEstadoRag === 'ACTIVAS' && !doc.activo_rag) {
        return false;
      }

      if (filtroEstadoRag === 'INACTIVAS' && doc.activo_rag) {
        return false;
      }

      if (!q) return true;

      const curso = cursoDocId ? mapaCursos.get(cursoDocId) : undefined;
      const etiquetaCurso = curso
        ? `${curso.nivel_basico}° básico ${curso.letra_paralelo} ${curso.anio_lectivo}`.toLowerCase()
        : '';

      return (
        doc.titulo_guia.toLowerCase().includes(q) ||
        doc.objetivo_oa.toLowerCase().includes(q) ||
        doc.nombre_archivo.toLowerCase().includes(q) ||
        (asig?.nombre_asignatura.toLowerCase().includes(q) ?? false) ||
        (asig?.codigo_mineduc.toLowerCase().includes(q) ?? false) ||
        etiquetaCurso.includes(q)
      );
    });
  }, [
    documentos,
    mapaAsignaturas,
    mapaCursos,
    filtroCursoId,
    filtroAsignaturaId,
    filtroEstadoRag,
    busquedaGuia,
  ]);

  const hayFiltrosActivos = Boolean(
    busquedaGuia.trim() ||
      filtroCursoId ||
      filtroAsignaturaId ||
      filtroEstadoRag !== 'TODAS'
  );

  const limpiarFiltrosGuias = () => {
    setBusquedaGuia('');
    setFiltroCursoId('');
    setFiltroAsignaturaId('');
    setFiltroEstadoRag('TODAS');
  };

  // Subir y vectorizar PDF.
  const handleSubirPdf = async (e: React.FormEvent) => {
    e.preventDefault();

    if (esCoordinadorUTP) return;

    setError(null);
    setResultadoUpload(null);
    setMensajeDocumento(null);

    const targetAsig = asignaturaId || asignaturas[0]?.asignatura_id;

    const tituloLimpio = tituloGuia.trim();
    const oaLimpio = objetivoOa.trim();

    if (!targetAsig) {
      setError('Primero crea o selecciona una asignatura.');
      return;
    }

    if (!tituloLimpio || !oaLimpio) {
      setError(
        'Completa el título de la guía y el Objetivo de Aprendizaje (OA).'
      );
      return;
    }

    if (!archivoPdf) {
      setError('Debes adjuntar un archivo en formato PDF.');
      return;
    }

    if (!archivoPdf.name.toLowerCase().endsWith('.pdf')) {
      setError('Solo se permiten archivos en formato PDF (.pdf).');
      return;
    }

    setSubiendo(true);

    try {
      const resp = await apiService.subirYVectorizarPDF({
        asignaturaId: targetAsig,
        tituloGuia: tituloLimpio,
        objetivoOa: oaLimpio,
        activoRag,
        archivoPdf,
      });

      setResultadoUpload(resp as DocumentoCurricularOut);

      setTituloGuia('');
      setObjetivoOa('');
      setArchivoPdf(null);
      setFileInputKey((k) => k + 1);

      await onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Error al subir y vectorizar el PDF.'
      );
    } finally {
      setSubiendo(false);
    }
  };

  // Obtener nombre de asignatura y curso si está disponible.
  const nombreAsignatura = (asigId: string) => {
    const asignatura = mapaAsignaturas.get(asigId);
    if (!asignatura) return asigId;

    const curso = mapaCursos.get(asignatura.curso_id);
    const prefijoCurso = curso
      ? `${curso.nivel_basico}° Básico ${curso.letra_paralelo} · `
      : '';

    return `${prefijoCurso}${asignatura.nombre_asignatura} (${asignatura.codigo_mineduc})`;
  };

  // Iniciar edición de una guía.
  const iniciarEdicion = (doc: DocumentoCurricularOut) => {
    setDocumentoEditando(doc.documento_id);
    setTituloEdicion(doc.titulo_guia);
    setObjetivoEdicion(doc.objetivo_oa);

    setError(null);
    setMensajeDocumento(null);
  };

  // Cancelar edición.
  const cancelarEdicion = () => {
    setDocumentoEditando(null);
    setTituloEdicion('');
    setObjetivoEdicion('');
  };

  // Guardar cambios de título y OA.
  const guardarEdicion = async (documentoId: string) => {
    const titulo = tituloEdicion.trim();
    const objetivo = objetivoEdicion.trim();

    if (!titulo || !objetivo) {
      setError(
        'El título y el objetivo de aprendizaje son obligatorios.'
      );
      return;
    }

    if (titulo.length < 2 || titulo.length > 200) {
      setError('El título debe tener entre 2 y 200 caracteres.');
      return;
    }

    if (objetivo.length < 2) {
      setError('El objetivo de aprendizaje es demasiado corto.');
      return;
    }

    setProcesandoDocumento(documentoId);
    setError(null);
    setMensajeDocumento(null);

    try {
      await apiService.actualizarDocumento(documentoId, {
        titulo_guia: titulo,
        objetivo_oa: objetivo,
      });

      cancelarEdicion();

      setMensajeDocumento(
        'Los datos de la guía se actualizaron correctamente.'
      );

      await onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar la guía.'
      );
    } finally {
      setProcesandoDocumento(null);
    }
  };

  // Activar o desactivar una guía para el RAG.
  const cambiarEstadoRag = async (doc: DocumentoCurricularOut) => {
    setProcesandoDocumento(doc.documento_id);
    setError(null);
    setMensajeDocumento(null);

    try {
      await apiService.actualizarDocumento(doc.documento_id, {
        activo_rag: !doc.activo_rag,
      });

      setMensajeDocumento(
        !doc.activo_rag
          ? 'La guía ahora está habilitada para el Tutor IA.'
          : 'La guía fue deshabilitada para el Tutor IA.'
      );

      await onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo cambiar el estado RAG.'
      );
    } finally {
      setProcesandoDocumento(null);
    }
  };

  // Eliminar una guía.
  const eliminarGuia = async (doc: DocumentoCurricularOut) => {
    const confirmado = window.confirm(
      `¿Estás seguro de eliminar "${doc.titulo_guia}"?\n\n` +
        'Se eliminarán también sus embeddings y el archivo PDF del servidor. ' +
        'Esta operación no se puede deshacer.'
    );

    if (!confirmado) return;

    setProcesandoDocumento(doc.documento_id);
    setError(null);
    setMensajeDocumento(null);

    try {
      await apiService.eliminarDocumento(doc.documento_id);

      if (documentoEditando === doc.documento_id) {
        cancelarEdicion();
      }

      setMensajeDocumento(
        'La guía y sus vectores fueron eliminados correctamente.'
      );

      await onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo eliminar la guía.'
      );
    } finally {
      setProcesandoDocumento(null);
    }
  };

  // ============================================================
  // VISTA DE GUÍAS CURRICULARES
  // ============================================================

  if (vista === 'guias') {
    return (
      <div className="space-y-6">
        {/* FORMULARIO DE SUBIDA */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2 mb-1">
            <FileUp className="w-5 h-5 text-indigo-600" />
            Carga de Guías PDF e Indexación RAG (pgvector)
          </h2>

          <p className="text-xs text-slate-500 mb-5">
            Sube guías digitales con texto seleccionable (
            <code>POST /api/v1/documentos/subir-y-vectorizar</code>
            ). Se genera hash SHA-256 para sincronización diferencial móvil.
          </p>

          {esCoordinadorUTP && (
            <div className="mb-4 p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs">
              Vista de supervisión institucional (
              <strong>COORDINADOR_UTP</strong>): la carga y vectorización
              de guías corresponde al rol <strong>DOCENTE</strong>.
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {resultadoUpload && (
            <div className="mb-4 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm space-y-1">
              <p className="font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                Guía vectorizada con éxito
              </p>

              <p>
                Chunks indexados en pgvector:{' '}
                <strong>
                  {resultadoUpload.total_chunks_vectorizados}
                </strong>{' '}
                | Peso:{' '}
                <strong>
                  {(resultadoUpload.peso_bytes / 1024).toFixed(1)} KB
                </strong>
              </p>

              <p className="text-xs font-mono break-all text-emerald-700">
                SHA-256: {resultadoUpload.hash_sha256}
              </p>
            </div>
          )}

          {!esCoordinadorUTP && (
            <form
              onSubmit={handleSubirPdf}
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Asignatura
                </label>

                <select
                  value={asignaturaId}
                  onChange={(e) => setAsignaturaId(e.target.value)}
                  required
                  disabled={asignaturas.length === 0 || subiendo}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  {asignaturas.length === 0 && (
                    <option value="">
                      No hay asignaturas disponibles
                    </option>
                  )}

                  {asignaturas.map((a) => {
                    const curso = mapaCursos.get(a.curso_id);
                    const prefijo = curso
                      ? `${curso.nivel_basico}°${curso.letra_paralelo} - `
                      : '';
                    return (
                      <option
                        key={a.asignatura_id}
                        value={a.asignatura_id}
                      >
                        {prefijo}
                        {a.nombre_asignatura} ({a.codigo_mineduc})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Objetivo de Aprendizaje (OA)
                </label>

                <input
                  type="text"
                  required
                  placeholder="Ej: OA 11 - Estados de la materia"
                  value={objetivoOa}
                  onChange={(e) => setObjetivoOa(e.target.value)}
                  disabled={subiendo}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Título de la Guía
                </label>

                <input
                  type="text"
                  required
                  placeholder="Ej: Guía de Aprendizaje Ciencias Naturales 4° Básico"
                  value={tituloGuia}
                  onChange={(e) => setTituloGuia(e.target.value)}
                  disabled={subiendo}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Archivo PDF curricular
                </label>

                <input
                  key={fileInputKey}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) =>
                    setArchivoPdf(e.target.files?.[0] || null)
                  }
                  disabled={subiendo}
                  className="w-full text-sm text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
                />
              </div>

              <div className="md:col-span-2 flex items-center justify-between flex-wrap gap-3">
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activoRag}
                    onChange={(e) => setActivoRag(e.target.checked)}
                    disabled={subiendo}
                    className="rounded text-indigo-600"
                  />

                  Habilitar inmediatamente para consultas del Tutor IA
                  (activo_rag)
                </label>

                <button
                  type="submit"
                  disabled={subiendo || asignaturas.length === 0}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-sm font-semibold flex items-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  {subiendo
                    ? 'Extrayendo y vectorizando...'
                    : 'Subir y Vectorizar PDF'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* LISTADO, BÚSQUEDA Y CRUD DE GUÍAS */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-800">
              Guías Curriculares Indexadas ({documentosFiltrados.length} de{' '}
              {documentos.length})
            </h3>

            {hayFiltrosActivos && (
              <button
                type="button"
                onClick={limpiarFiltrosGuias}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Limpiar filtros
              </button>
            )}
          </div>

          {/* BARRA DE BÚSQUEDA Y FILTROS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={busquedaGuia}
                onChange={(e) => setBusquedaGuia(e.target.value)}
                placeholder="Buscar por título, OA o PDF..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
              />
            </div>

            <select
              value={filtroCursoId}
              onChange={(e) => setFiltroCursoId(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
            >
              <option value="">Todos los cursos</option>
              {cursos.map((c) => (
                <option key={c.curso_id} value={c.curso_id}>
                  {c.nivel_basico}° Básico {c.letra_paralelo} ({c.anio_lectivo})
                </option>
              ))}
            </select>

            <select
              value={filtroAsignaturaId}
              onChange={(e) => setFiltroAsignaturaId(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
            >
              <option value="">Todas las asignaturas</option>
              {asignaturasDisponiblesFiltro.map((a) => (
                <option key={a.asignatura_id} value={a.asignatura_id}>
                  {a.nombre_asignatura} ({a.codigo_mineduc})
                </option>
              ))}
            </select>

            <select
              value={filtroEstadoRag}
              onChange={(e) =>
                setFiltroEstadoRag(
                  e.target.value as 'TODAS' | 'ACTIVAS' | 'INACTIVAS'
                )
              }
              className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
            >
              <option value="TODAS">Estado RAG: Todas</option>
              <option value="ACTIVAS">Solo RAG Activo</option>
              <option value="INACTIVAS">Solo RAG Inactivo</option>
            </select>
          </div>

          {mensajeDocumento && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {mensajeDocumento}
            </div>
          )}

          {documentos.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-300">
              Todavía no hay guías curriculares registradas.
            </div>
          ) : documentosFiltrados.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-300">
              No se encontraron guías que coincidan con los filtros aplicados.
            </div>
          ) : (
            <div className="space-y-3">
              {documentosFiltrados.map((doc) => {
                const editando =
                  documentoEditando === doc.documento_id;

                const procesando =
                  procesandoDocumento === doc.documento_id;

                return (
                  <div
                    key={doc.documento_id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3"
                  >
                    {editando ? (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Título de la guía
                          </label>

                          <input
                            type="text"
                            value={tituloEdicion}
                            onChange={(e) =>
                              setTituloEdicion(e.target.value)
                            }
                            maxLength={200}
                            disabled={procesando}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Objetivo de Aprendizaje
                          </label>

                          <input
                            type="text"
                            value={objetivoEdicion}
                            onChange={(e) =>
                              setObjetivoEdicion(e.target.value)
                            }
                            disabled={procesando}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                          />
                        </div>

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={cancelarEdicion}
                            disabled={procesando}
                            className="px-3 py-2 rounded-lg border border-slate-300 text-slate-600 text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
                          >
                            <X className="w-4 h-4" />
                            Cancelar
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              void guardarEdicion(doc.documento_id)
                            }
                            disabled={procesando}
                            className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1"
                          >
                            <Save className="w-4 h-4" />
                            Guardar cambios
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-bold text-slate-900 text-sm">
                            {doc.titulo_guia}
                          </p>

                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`px-2 py-0.5 text-[11px] font-semibold rounded-full ${
                                doc.activo_rag
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {doc.activo_rag
                                ? 'RAG Activo'
                                : 'RAG Inactivo'}
                            </span>

                            <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-indigo-100 text-indigo-800">
                              {doc.objetivo_oa}
                            </span>
                          </div>
                        </div>

                        <p className="text-xs text-slate-600">
                          {nombreAsignatura(doc.asignatura_id)} • Archivo:{' '}
                          {doc.nombre_archivo} (
                          {(doc.peso_bytes / 1024).toFixed(1)} KB) •
                          Chunks: {doc.total_chunks_vectorizados}
                        </p>

                        <p className="text-[11px] font-mono text-slate-400 break-all">
                          SHA-256 (sync móvil): {doc.hash_sha256}
                        </p>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
                          <button
                            type="button"
                            onClick={() => void cambiarEstadoRag(doc)}
                            disabled={
                              procesando ||
                              documentoEditando !== null ||
                              procesandoDocumento !== null
                            }
                            className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1 disabled:opacity-50 ${
                              doc.activo_rag
                                ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                            {doc.activo_rag
                              ? 'Desactivar RAG'
                              : 'Activar RAG'}
                          </button>

                          <button
                            type="button"
                            onClick={() => iniciarEdicion(doc)}
                            disabled={
                              procesando ||
                              documentoEditando !== null ||
                              procesandoDocumento !== null
                            }
                            className="px-3 py-2 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Editar
                          </button>

                          <button
                            type="button"
                            onClick={() => void eliminarGuia(doc)}
                            disabled={
                              procesando ||
                              documentoEditando !== null ||
                              procesandoDocumento !== null
                            }
                            className="px-3 py-2 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Eliminar
                          </button>
                        </div>
                      </>
                    )}

                    {procesando && (
                      <p className="text-xs text-indigo-600 font-medium">
                        Procesando operación...
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================
  // VISTA MÉTRICAS ANONIMIZADAS (KPI-03 + ANALÍTICA UTP)
  // ============================================================

  const entradasTopicos: Array<[string, number]> = metricas
    ? Object.entries(
        metricas.objetivos_aprendizaje_mas_consultados || {}
      )
        .map(
          ([topico, val]): [string, number] => [
            topico,
            Number(val) || 0,
          ]
        )
        .sort((a, b) => b[1] - a[1])
    : [];

  const maxValor = Math.max(
    ...entradasTopicos.map(([, v]) => v),
    1
  );

  const guiasActivas = documentos.filter(
    (d) => d.activo_rag
  ).length;

  return (
    <div className="space-y-6">
      {esCoordinadorUTP && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600">
              <Layers className="w-5 h-5" />
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase text-slate-500">
                Cursos Activos
              </p>

              <p className="text-2xl font-bold text-slate-900">
                {cursos.length}
              </p>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600">
              <Layers className="w-5 h-5" />
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase text-slate-500">
                Asignaturas
              </p>

              <p className="text-2xl font-bold text-slate-900">
                {asignaturas.length}
              </p>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600">
              <FileUp className="w-5 h-5" />
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase text-slate-500">
                Guías RAG Activas
              </p>

              <p className="text-2xl font-bold text-slate-900">
                {guiasActivas} / {documentos.length}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-indigo-600" />

              {esCoordinadorUTP
                ? 'Analítica Curricular y Rendimiento RAG por Curso (UTP)'
                : 'Panel de Métricas Docentes Anonimizadas (KPI-03)'}
            </h2>

            <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Privacy by Design: estadísticas agregadas por curso sin
              exponer datos personales ni alias individuales.
            </p>
          </div>

          <select
            value={cursoMetricaId}
            onChange={(e) => setCursoMetricaId(e.target.value)}
            className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-medium"
          >
            {cursos.map((c) => (
              <option key={c.curso_id} value={c.curso_id}>
                {c.nivel_basico}° Básico {c.letra_paralelo} (
                {c.anio_lectivo})
              </option>
            ))}
          </select>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            {error}
          </div>
        )}

        {cargandoMetricas && (
          <p className="text-sm text-slate-500">
            Cargando métricas del curso...
          </p>
        )}

        {metricas && !cargandoMetricas && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-xs font-semibold text-slate-500 uppercase">
                  Total interacciones RAG
                </p>

                <p className="text-3xl font-bold text-slate-900 mt-1">
                  {metricas.total_interacciones_procesadas}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-xs font-semibold text-emerald-700 uppercase">
                  Consultas contextualizadas (APROBADO)
                </p>

                <p className="text-3xl font-bold text-emerald-800 mt-1">
                  {metricas.consultas_contextualizadas_exitosas}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200">
                <p className="text-xs font-semibold text-indigo-700 uppercase">
                  KPI-03 Precisión Curricular RAG
                </p>

                <p className="text-3xl font-bold text-indigo-800 mt-1">
                  {metricas.kpi_03_tasa_precision_rag_porcentaje}%
                </p>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-bold text-slate-800 mb-3">
                Desglose de Objetivos de Aprendizaje (OA) y Contención
                Guardrails
              </h3>

              {entradasTopicos.length === 0 ? (
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4">
                  Aún no hay interacciones RAG registradas para este
                  curso.
                </p>
              ) : (
                <div className="space-y-3">
                  {entradasTopicos.map(([topico, cantidad]) => {
                    const esBloqueo =
                      topico.includes('GUARDRAIL') ||
                      topico.includes('FUERA_DE_CONTEXTO');

                    const ancho = Math.round(
                      (cantidad / maxValor) * 100
                    );

                    return (
                      <div key={topico}>
                        <div className="flex justify-between text-xs font-medium mb-1">
                          <span
                            className={
                              esBloqueo
                                ? 'text-amber-700 font-semibold'
                                : 'text-slate-700'
                            }
                          >
                            {topico}
                          </span>

                          <span className="text-slate-600">
                            {cantidad} consultas
                          </span>
                        </div>

                        <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            style={{ width: `${ancho}%` }}
                            className={`h-full rounded-full ${
                              esBloqueo
                                ? 'bg-amber-500'
                                : 'bg-indigo-600'
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}