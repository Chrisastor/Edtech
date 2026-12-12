import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  CheckCircle2,
  AlertTriangle,
  Users,
  Megaphone,
  BookOpen,
  Pencil,
  Trash2,
  X,
  Search,
} from 'lucide-react';
import {
  AsignaturaOut,
  ComunicadoOut,
  CursoOut,
  MatriculaVinculoOut,
  UsuarioResumen,
} from '../types/api';
import { apiService } from '../services/api';

interface Props {
  vista: 'cursos' | 'matriculas' | 'comunicados';
  cursos: CursoOut[];
  asignaturas: AsignaturaOut[];
  estudiantes: UsuarioResumen[];
  apoderados: UsuarioResumen[];
  matriculas: MatriculaVinculoOut[];
  comunicados: ComunicadoOut[];
  soloLectura?: boolean;
  onRefresh: () => Promise<void>;
}

export default function AcademicModules({
  vista,
  cursos,
  asignaturas,
  estudiantes,
  apoderados,
  matriculas,
  comunicados,
  soloLectura = false,
  onRefresh,
}: Props) {
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<boolean>(false);

  // Estado Cursos (Crear / Editar)
  const [editandoCursoId, setEditandoCursoId] = useState<string | null>(null);
  const [nivelBasico, setNivelBasico] = useState<number>(4);
  const [letraParalelo, setLetraParalelo] = useState<string>('A');
  const [anioLectivo, setAnioLectivo] = useState<number>(2026);

  // Estado Asignaturas (Crear / Editar)
  const [editandoAsignaturaId, setEditandoAsignaturaId] = useState<string | null>(null);
  const [asigCursoId, setAsigCursoId] = useState<string>(cursos[0]?.curso_id || '');
  const [nombreAsignatura, setNombreAsignatura] = useState<string>('');
  const [codigoMineduc, setCodigoMineduc] = useState<string>('');
  const [filtroAsignatura, setFiltroAsignatura] = useState<string>('');

  // Estado Matrícula + Vínculo Parental
  const [matCursoId, setMatCursoId] = useState<string>(cursos[0]?.curso_id || '');
  const [estudianteId, setEstudianteId] = useState<string>(estudiantes[0]?.usuario_id || '');
  const [apoderadoId, setApoderadoId] = useState<string>(apoderados[0]?.usuario_id || '');
  const [parentesco, setParentesco] = useState<string>('Apoderado Titular');

  // Estado Comunicados
  const [comCursoId, setComCursoId] = useState<string>(cursos[0]?.curso_id || '');
  const [comTitulo, setComTitulo] = useState<string>('');
  const [comFecha, setComFecha] = useState<string>('2026-12-10');
  const [filtroComunicado, setFiltroComunicado] = useState<string>('');

  useEffect(() => {
    if (cursos.length === 0) {
      setAsigCursoId('');
      setMatCursoId('');
      setComCursoId('');
      return;
    }

    const idsCursos = new Set(cursos.map((c) => c.curso_id));
    const primerCurso = cursos[0].curso_id;

    setAsigCursoId((prev) => (prev && idsCursos.has(prev) ? prev : primerCurso));
    setMatCursoId((prev) => (prev && idsCursos.has(prev) ? prev : primerCurso));
    setComCursoId((prev) => (prev && idsCursos.has(prev) ? prev : primerCurso));
  }, [cursos]);

  useEffect(() => {
    if (estudiantes.length === 0) {
      setEstudianteId('');
      return;
    }
    const idsEst = new Set(estudiantes.map((e) => e.usuario_id));
    setEstudianteId((prev) => (prev && idsEst.has(prev) ? prev : estudiantes[0].usuario_id));
  }, [estudiantes]);

  useEffect(() => {
    if (apoderados.length === 0) {
      setApoderadoId('');
      return;
    }
    const idsApo = new Set(apoderados.map((a) => a.usuario_id));
    setApoderadoId((prev) => (prev && idsApo.has(prev) ? prev : apoderados[0].usuario_id));
  }, [apoderados]);

  const limpiarAvisos = () => {
    setMensaje(null);
    setError(null);
  };

  const mapaCursos = useMemo(
    () => new Map(cursos.map((item) => [item.curso_id, item])),
    [cursos]
  );

  const etiquetaCurso = (cursoId: string) => {
    const c = mapaCursos.get(cursoId);
    return c ? `${c.nivel_basico}° Básico ${c.letra_paralelo} (${c.anio_lectivo})` : cursoId;
  };

  const asignaturasFiltradas = useMemo(() => {
    const q = filtroAsignatura.trim().toLowerCase();
    if (!q) return asignaturas;
    return asignaturas.filter((a) => {
      const textoCurso = etiquetaCurso(a.curso_id).toLowerCase();
      return (
        a.nombre_asignatura.toLowerCase().includes(q) ||
        a.codigo_mineduc.toLowerCase().includes(q) ||
        textoCurso.includes(q)
      );
    });
  }, [asignaturas, filtroAsignatura, mapaCursos]);

  const comunicadosFiltrados = useMemo(() => {
    const q = filtroComunicado.trim().toLowerCase();
    if (!q) return comunicados;
    return comunicados.filter((com) => {
      const textoCurso = etiquetaCurso(com.curso_id).toLowerCase();
      return (
        com.titulo.toLowerCase().includes(q) ||
        com.fecha_evento.toLowerCase().includes(q) ||
        textoCurso.includes(q)
      );
    });
  }, [comunicados, filtroComunicado, mapaCursos]);

  // --- CRUD CURSOS ---
  const iniciarEdicionCurso = (c: CursoOut) => {
    limpiarAvisos();
    setEditandoCursoId(c.curso_id);
    setNivelBasico(c.nivel_basico);
    setLetraParalelo(c.letra_paralelo);
    setAnioLectivo(c.anio_lectivo);
  };

  const cancelarEdicionCurso = () => {
    setEditandoCursoId(null);
    setNivelBasico(4);
    setLetraParalelo('A');
    setAnioLectivo(2026);
  };

  const handleGuardarCurso = async (e: React.FormEvent) => {
    e.preventDefault();
    if (soloLectura) return;
    limpiarAvisos();

    const paraleloLimpio = letraParalelo.trim().toUpperCase();
    if (nivelBasico < 1 || nivelBasico > 6) {
      setError('El nivel básico debe estar entre 1° y 6° Básico.');
      return;
    }
    if (!/^[A-Z]$/.test(paraleloLimpio)) {
      setError('El paralelo debe ser una sola letra (A-Z).');
      return;
    }

    setEnviando(true);
    try {
      if (editandoCursoId) {
        const actualizado = await apiService.actualizarCurso(editandoCursoId, {
          nivel_basico: Number(nivelBasico),
          letra_paralelo: paraleloLimpio,
          anio_lectivo: Number(anioLectivo),
        });
        setMensaje(
          `Curso ${actualizado.nivel_basico}° Básico ${actualizado.letra_paralelo} actualizado.`
        );
        cancelarEdicionCurso();
      } else {
        const creado = await apiService.crearCurso({
          nivel_basico: Number(nivelBasico),
          letra_paralelo: paraleloLimpio,
          anio_lectivo: Number(anioLectivo),
        });
        setMensaje(
          `Curso ${creado.nivel_basico}° Básico ${creado.letra_paralelo} creado correctamente.`
        );
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el curso.');
    } finally {
      setEnviando(false);
    }
  };

  const handleEliminarCurso = async (c: CursoOut) => {
    if (soloLectura) return;
    if (
      !window.confirm(
        `¿Seguro que deseas eliminar ${c.nivel_basico}° Básico ${c.letra_paralelo} (${c.anio_lectivo})? Se eliminarán también sus asignaturas y guías asociadas.`
      )
    ) {
      return;
    }
    limpiarAvisos();
    setEnviando(true);
    try {
      await apiService.eliminarCurso(c.curso_id);
      if (editandoCursoId === c.curso_id) cancelarEdicionCurso();
      setMensaje(`Curso ${c.nivel_basico}° Básico ${c.letra_paralelo} eliminado.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el curso.');
    } finally {
      setEnviando(false);
    }
  };

  // --- CRUD ASIGNATURAS ---
  const iniciarEdicionAsignatura = (a: AsignaturaOut) => {
    limpiarAvisos();
    setEditandoAsignaturaId(a.asignatura_id);
    setAsigCursoId(a.curso_id);
    setNombreAsignatura(a.nombre_asignatura);
    setCodigoMineduc(a.codigo_mineduc);
  };

  const cancelarEdicionAsignatura = () => {
    setEditandoAsignaturaId(null);
    setNombreAsignatura('');
    setCodigoMineduc('');
  };

  const handleGuardarAsignatura = async (e: React.FormEvent) => {
    e.preventDefault();
    if (soloLectura) return;
    limpiarAvisos();

    const targetCurso = asigCursoId || cursos[0]?.curso_id;
    const nombreLimpio = nombreAsignatura.trim();
    const codigoLimpio = codigoMineduc.trim().toUpperCase();

    if (!targetCurso) {
      setError('Primero debes crear o seleccionar un curso.');
      return;
    }
    if (!nombreLimpio || !codigoLimpio) {
      setError('Completa el nombre de la asignatura y el código MINEDUC.');
      return;
    }

    setEnviando(true);
    try {
      if (editandoAsignaturaId) {
        const actualizada = await apiService.actualizarAsignatura(editandoAsignaturaId, {
          curso_id: targetCurso,
          nombre_asignatura: nombreLimpio,
          codigo_mineduc: codigoLimpio,
        });
        setMensaje(
          `Asignatura ${actualizada.nombre_asignatura} (${actualizada.codigo_mineduc}) actualizada.`
        );
        cancelarEdicionAsignatura();
      } else {
        const creada = await apiService.crearAsignatura({
          curso_id: targetCurso,
          nombre_asignatura: nombreLimpio,
          codigo_mineduc: codigoLimpio,
        });
        setMensaje(
          `Asignatura ${creada.nombre_asignatura} (${creada.codigo_mineduc}) registrada.`
        );
        setNombreAsignatura('');
        setCodigoMineduc('');
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la asignatura.');
    } finally {
      setEnviando(false);
    }
  };

  const handleEliminarAsignatura = async (a: AsignaturaOut) => {
    if (soloLectura) return;
    if (
      !window.confirm(
        `¿Seguro que deseas eliminar la asignatura ${a.nombre_asignatura} (${a.codigo_mineduc})?`
      )
    ) {
      return;
    }
    limpiarAvisos();
    setEnviando(true);
    try {
      await apiService.eliminarAsignatura(a.asignatura_id);
      if (editandoAsignaturaId === a.asignatura_id) cancelarEdicionAsignatura();
      setMensaje(`Asignatura ${a.nombre_asignatura} eliminada.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la asignatura.');
    } finally {
      setEnviando(false);
    }
  };

  // --- MATRÍCULAS ---
  const handleMatricular = async (e: React.FormEvent) => {
    e.preventDefault();
    if (soloLectura) return;
    limpiarAvisos();

    const targetCurso = matCursoId || cursos[0]?.curso_id;
    const targetEst = estudianteId.trim() || estudiantes[0]?.usuario_id;
    const targetApo = apoderadoId.trim() || apoderados[0]?.usuario_id;

    if (!targetCurso || !targetEst || !targetApo) {
      setError('Selecciona un curso, un estudiante y un apoderado válidos.');
      return;
    }

    setEnviando(true);
    try {
      const res = await apiService.matricularYVincularApoderado({
        curso_id: targetCurso,
        estudiante_id: targetEst,
        apoderado_id: targetApo,
        parentesco: parentesco.trim() || 'Apoderado Titular',
      });
      setMensaje(res.mensaje);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la matrícula.');
    } finally {
      setEnviando(false);
    }
  };

  // --- COMUNICADOS ---
  const handlePublicarComunicado = async (e: React.FormEvent) => {
    e.preventDefault();
    if (soloLectura) return;
    limpiarAvisos();

    const targetCurso = comCursoId || cursos[0]?.curso_id;
    const tituloLimpio = comTitulo.trim();

    if (!targetCurso) {
      setError('Selecciona un curso válido.');
      return;
    }
    if (!tituloLimpio || !comFecha) {
      setError('Completa el título del comunicado y la fecha del evento.');
      return;
    }

    setEnviando(true);
    try {
      const res = await apiService.publicarComunicado({
        curso_id: targetCurso,
        titulo: tituloLimpio,
        fecha_evento: comFecha,
      });
      const sufijoId = res.comunicado_id ? ` (ID: ${res.comunicado_id.slice(0, 8)}...)` : '';
      setMensaje(`${res.mensaje}${sufijoId}`);
      setComTitulo('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo publicar el comunicado.');
    } finally {
      setEnviando(false);
    }
  };

  const handleEliminarComunicado = async (com: ComunicadoOut) => {
    if (soloLectura) return;
    if (!window.confirm(`¿Eliminar el comunicado "${com.titulo}"?`)) return;
    limpiarAvisos();
    setEnviando(true);
    try {
      await apiService.eliminarComunicado(com.comunicado_id);
      setMensaje('Comunicado eliminado.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el comunicado.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="space-y-6">
      {mensaje && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{mensaje}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {vista === 'cursos' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* CRUD Cursos */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2 mb-1">
              <BookOpen className="w-5 h-5 text-indigo-600" />
              Cursos (1° a 6° Básico)
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Gestión institucional UTP y Docente (<code>/api/v1/cursos</code>).
            </p>

            {!soloLectura && (
              <form onSubmit={handleGuardarCurso} className="space-y-4 mb-6">
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Nivel (1-6)
                    </label>
                    <select
                      value={nivelBasico}
                      onChange={(e) => setNivelBasico(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                    >
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n}° Básico
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Paralelo
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={1}
                      value={letraParalelo}
                      onChange={(e) => setLetraParalelo(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Año</label>
                    <input
                      type="number"
                      required
                      min={2020}
                      max={2100}
                      value={anioLectivo}
                      onChange={(e) => setAnioLectivo(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={enviando}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-sm font-semibold flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    {enviando
                      ? 'Guardando...'
                      : editandoCursoId
                      ? 'Guardar Cambios'
                      : 'Registrar Curso'}
                  </button>
                  {editandoCursoId && (
                    <button
                      type="button"
                      onClick={cancelarEdicionCurso}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-semibold flex items-center gap-1"
                    >
                      <X className="w-4 h-4" /> Cancelar
                    </button>
                  )}
                </div>
              </form>
            )}

            <div>
              <h3 className="text-xs font-bold text-slate-500 uppercase mb-2">
                Cursos Activos ({cursos.length})
              </h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {cursos.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-slate-500">No hay cursos registrados aún.</p>
                ) : (
                  cursos.map((c) => (
                    <div
                      key={c.curso_id}
                      className="px-4 py-2.5 flex justify-between items-center text-sm bg-slate-50/50"
                    >
                      <div>
                        <span className="font-semibold text-slate-800">
                          {c.nivel_basico}° Básico {c.letra_paralelo}
                        </span>
                        <span className="ml-2 text-xs text-slate-500">Año {c.anio_lectivo}</span>
                      </div>
                      {!soloLectura && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => iniciarEdicionCurso(c)}
                            title="Editar curso"
                            className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEliminarCurso(c)}
                            title="Eliminar curso"
                            className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* CRUD Asignaturas */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900 mb-1">Asignaturas Curriculares</h2>
            <p className="text-xs text-slate-500 mb-4">
              Asocia cada asignatura a un curso y su código oficial MINEDUC (
              <code>/api/v1/asignaturas</code>).
            </p>

            {!soloLectura && (
              <form onSubmit={handleGuardarAsignatura} className="space-y-4 mb-6">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Curso</label>
                  <select
                    value={asigCursoId}
                    onChange={(e) => setAsigCursoId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    {cursos.map((c) => (
                      <option key={c.curso_id} value={c.curso_id}>
                        {c.nivel_basico}° Básico {c.letra_paralelo} ({c.anio_lectivo})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Nombre asignatura
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej: Historia y Geografía"
                      value={nombreAsignatura}
                      onChange={(e) => setNombreAsignatura(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Código MINEDUC
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej: HIS04"
                      value={codigoMineduc}
                      onChange={(e) => setCodigoMineduc(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm uppercase"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={enviando}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-sm font-semibold flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    {enviando
                      ? 'Guardando...'
                      : editandoAsignaturaId
                      ? 'Guardar Cambios'
                      : 'Guardar Asignatura'}
                  </button>
                  {editandoAsignaturaId && (
                    <button
                      type="button"
                      onClick={cancelarEdicionAsignatura}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-semibold flex items-center gap-1"
                    >
                      <X className="w-4 h-4" /> Cancelar
                    </button>
                  )}
                </div>
              </form>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="text-xs font-bold text-slate-500 uppercase">
                Asignaturas Registradas ({asignaturasFiltradas.length} de {asignaturas.length})
              </h3>
              {asignaturas.length > 3 && (
                <div className="relative w-full sm:w-52">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={filtroAsignatura}
                    onChange={(e) => setFiltroAsignatura(e.target.value)}
                    placeholder="Filtrar asignatura o código..."
                    className="w-full pl-8 pr-2.5 py-1 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              )}
            </div>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {asignaturasFiltradas.length === 0 ? (
                <p className="px-4 py-3 text-xs text-slate-500">
                  {asignaturas.length === 0
                    ? 'No hay asignaturas registradas aún.'
                    : 'No hay asignaturas que coincidan con el filtro.'}
                </p>
              ) : (
                asignaturasFiltradas.map((a) => (
                  <div
                    key={a.asignatura_id}
                    className="px-4 py-2.5 flex justify-between items-center text-sm"
                  >
                    <div>
                      <p className="font-semibold text-slate-800">{a.nombre_asignatura}</p>
                      <p className="text-xs text-slate-500">{etiquetaCurso(a.curso_id)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 text-xs font-mono font-semibold bg-indigo-50 text-indigo-700 rounded">
                        {a.codigo_mineduc}
                      </span>
                      {!soloLectura && (
                        <>
                          <button
                            type="button"
                            onClick={() => iniciarEdicionAsignatura(a)}
                            title="Editar asignatura"
                            className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEliminarAsignatura(a)}
                            title="Eliminar asignatura"
                            className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {vista === 'matriculas' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2 mb-1">
            <Users className="w-5 h-5 text-indigo-600" />
            Matrícula y Vínculo Parental (Respaldo UTP / Docente)
          </h2>
          <p className="text-xs text-slate-500 mb-5">
            Los estudiantes y apoderados pueden vincularse solos al registrarse con su código de 4
            dígitos. Usa este panel para asignar curso a alumnos pendientes o resolver excepciones.
          </p>

          {!soloLectura && (
            <form
              onSubmit={handleMatricular}
              className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Curso</label>
                <select
                  value={matCursoId}
                  onChange={(e) => setMatCursoId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  {cursos.map((c) => (
                    <option key={c.curso_id} value={c.curso_id}>
                      {c.nivel_basico}° Básico {c.letra_paralelo}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Parentesco
                </label>
                <input
                  type="text"
                  required
                  value={parentesco}
                  onChange={(e) => setParentesco(e.target.value)}
                  placeholder="Ej: Madre / Padre / Tutor Legal"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Estudiante (alias y código familiar)
                </label>
                {estudiantes.length > 0 ? (
                  <select
                    value={estudianteId}
                    onChange={(e) => setEstudianteId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    {estudiantes.map((est) => (
                      <option key={est.usuario_id} value={est.usuario_id}>
                        {est.nombre_visible} — Alias: {est.alias_infantil || 'Sin alias'}{' '}
                        {est.codigo_vinculacion ? `[Cód: ${est.codigo_vinculacion}]` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    placeholder="No hay estudiantes registrados"
                    value={estudianteId}
                    onChange={(e) => setEstudianteId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                  />
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Apoderado mediador
                </label>
                {apoderados.length > 0 ? (
                  <select
                    value={apoderadoId}
                    onChange={(e) => setApoderadoId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    {apoderados.map((apo) => (
                      <option key={apo.usuario_id} value={apo.usuario_id}>
                        {apo.nombre_visible} ({apo.email_login})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    placeholder="No hay apoderados registrados"
                    value={apoderadoId}
                    onChange={(e) => setApoderadoId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                  />
                )}
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={enviando}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-sm font-semibold"
                >
                  {enviando ? 'Registrando...' : 'Matricular y Vincular Apoderado'}
                </button>
              </div>
            </form>
          )}

          <h3 className="text-xs font-bold text-slate-500 uppercase mb-2">
            Vínculos Registrados ({matriculas.length})
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-2.5">Curso</th>
                  <th className="px-4 py-2.5">Estudiante</th>
                  <th className="px-4 py-2.5">Apoderado</th>
                  <th className="px-4 py-2.5">Parentesco</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {matriculas.map((m) => (
                  <tr key={m.matricula_id}>
                    <td className="px-4 py-2.5 font-medium">{etiquetaCurso(m.curso_id)}</td>
                    <td className="px-4 py-2.5">{m.estudiante_nombre || m.estudiante_id}</td>
                    <td className="px-4 py-2.5">
                      {m.apoderado_nombre || m.apoderado_id || 'Pendiente de código'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{m.parentesco}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {vista === 'comunicados' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2 mb-1">
            <Megaphone className="w-5 h-5 text-indigo-600" />
            Comunicados Oficiales y Fechas de Evaluación
          </h2>
          <p className="text-xs text-slate-500 mb-5">
            Publica avisos visibles para las familias del curso (
            <code>/api/v1/comunicados</code>).
          </p>

          {!soloLectura && (
            <form
              onSubmit={handlePublicarComunicado}
              className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Curso</label>
                <select
                  value={comCursoId}
                  onChange={(e) => setComCursoId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  {cursos.map((c) => (
                    <option key={c.curso_id} value={c.curso_id}>
                      {c.nivel_basico}° Básico {c.letra_paralelo}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Fecha del evento
                </label>
                <input
                  type="date"
                  required
                  value={comFecha}
                  onChange={(e) => setComFecha(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Título / Mensaje del comunicado (máx. 150 caracteres)
                </label>
                <input
                  type="text"
                  required
                  maxLength={150}
                  placeholder="Ej: Prueba de Matemática OA 03 — Traer regla y lápiz grafito"
                  value={comTitulo}
                  onChange={(e) => setComTitulo(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <button
                  type="submit"
                  disabled={enviando}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-sm font-semibold"
                >
                  {enviando ? 'Publicando...' : 'Publicar Comunicado'}
                </button>
              </div>
            </form>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h3 className="text-xs font-bold text-slate-500 uppercase">
              Comunicados Publicados ({comunicadosFiltrados.length} de {comunicados.length})
            </h3>
            {comunicados.length > 3 && (
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={filtroComunicado}
                  onChange={(e) => setFiltroComunicado(e.target.value)}
                  placeholder="Buscar comunicado o curso..."
                  className="w-full pl-8 pr-2.5 py-1 border border-slate-300 rounded-lg text-xs"
                />
              </div>
            )}
          </div>
          <div className="space-y-2.5">
            {comunicadosFiltrados.length === 0 ? (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4">
                {comunicados.length === 0
                  ? 'No hay comunicados publicados aún.'
                  : 'No hay comunicados que coincidan con la búsqueda.'}
              </p>
            ) : (
              comunicadosFiltrados.map((com) => (
                <div
                  key={com.comunicado_id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                >
                  <div>
                    <p className="font-semibold text-slate-900 text-sm">{com.titulo}</p>
                    <p className="text-xs text-slate-500">{etiquetaCurso(com.curso_id)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 text-xs font-semibold bg-indigo-100 text-indigo-800 rounded-full w-fit">
                      Evento: {com.fecha_evento}
                    </span>
                    {!soloLectura && (
                      <button
                        type="button"
                        onClick={() => handleEliminarComunicado(com)}
                        title="Eliminar comunicado"
                        className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}