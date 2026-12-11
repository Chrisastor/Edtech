import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Bot,
  Send,
  LogOut,
  Sparkles,
  Megaphone,
  FileText,
  CheckCircle2,
  Lightbulb,
  Download,
  Eye,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import {
  AsignaturaOut,
  ComunicadoOut,
  CursoOut,
  DocumentoCurricularOut,
} from '../types/api';

type ConsultaRAGResultado = Awaited<ReturnType<typeof apiService.consultarRAG>>;

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1'
).replace(/\/+$/, '');

export default function FamiliaWorkspacePage() {
  const { session, logout } = useAuth();
  const esEstudiante = session?.rol_activo === 'ESTUDIANTE';

  const [cursos, setCursos] = useState<CursoOut[]>([]);
  const [asignaturas, setAsignaturas] = useState<AsignaturaOut[]>([]);
  const [documentos, setDocumentos] = useState<DocumentoCurricularOut[]>([]);
  const [comunicados, setComunicados] = useState<ComunicadoOut[]>([]);

  const [cursoId, setCursoId] = useState<string>('');
  const [asignaturaId, setAsignaturaId] = useState<string>('');
  const [pregunta, setPregunta] = useState<string>('');
  const [respuestaRAG, setRespuestaRAG] = useState<ConsultaRAGResultado | null>(null);
  const [consultando, setConsultando] = useState<boolean>(false);
  const [errorConsulta, setErrorConsulta] = useState<string | null>(null);

  const [guiaActiva, setGuiaActiva] = useState<DocumentoCurricularOut | null>(null);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [cargandoPdf, setCargandoPdf] = useState<boolean>(false);
  const [descargandoId, setDescargandoId] = useState<string | null>(null);
  const [errorGuia, setErrorGuia] = useState<string | null>(null);

  useEffect(() => {
    Promise.allSettled([
      apiService.listarCursos(),
      apiService.listarAsignaturas(),
      apiService.listarDocumentos(),
      apiService.listarComunicados(),
    ]).then(([resC, resA, resD, resCom]) => {
      if (resC.status === 'fulfilled') {
        setCursos(resC.value);
        if (resC.value.length > 0) setCursoId(resC.value[0].curso_id);
      }
      if (resA.status === 'fulfilled') {
        setAsignaturas(resA.value);
      }
      if (resD.status === 'fulfilled') {
        setDocumentos(resD.value);
      }
      if (resCom.status === 'fulfilled') {
        setComunicados(resCom.value);
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) {
        URL.revokeObjectURL(pdfPreviewUrl);
      }
    };
  }, [pdfPreviewUrl]);

  const asignaturasFiltradas = asignaturas.filter((a) => !cursoId || a.curso_id === cursoId);

  useEffect(() => {
    if (asignaturasFiltradas.length > 0) {
      if (!asignaturasFiltradas.some((a) => a.asignatura_id === asignaturaId)) {
        setAsignaturaId(asignaturasFiltradas[0].asignatura_id);
      }
    } else {
      setAsignaturaId('');
    }
  }, [cursoId, asignaturasFiltradas, asignaturaId]);

  const asignaturaActual = asignaturasFiltradas.find((a) => a.asignatura_id === asignaturaId);
  const docsAsignatura = documentos.filter((d) => !asignaturaId || d.asignatura_id === asignaturaId);

  const obtenerBlobPdfAutenticado = async (documentoId: string): Promise<Blob> => {
    const token = session?.access_token || localStorage.getItem('access_token') || '';
    const res = await fetch(
      `${API_BASE_URL}/documentos/${encodeURIComponent(documentoId)}/descargar`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }
    );

    if (!res.ok) {
      throw new Error(`No se pudo obtener el archivo PDF (HTTP ${res.status})`);
    }

    return res.blob();
  };

  const handleAbrirVisorGuia = async (doc: DocumentoCurricularOut) => {
    if (pdfPreviewUrl) {
      URL.revokeObjectURL(pdfPreviewUrl);
      setPdfPreviewUrl(null);
    }
    setErrorGuia(null);
    setGuiaActiva(doc);
    setCargandoPdf(true);

    try {
      const blob = await obtenerBlobPdfAutenticado(doc.documento_id);
      const pdfBlob =
        blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
      const objectUrl = URL.createObjectURL(pdfBlob);
      setPdfPreviewUrl(objectUrl);
    } catch (err) {
      setErrorGuia(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar la vista previa del PDF.'
      );
    } finally {
      setCargandoPdf(false);
    }
  };

  const handleCerrarVisorGuia = () => {
    if (pdfPreviewUrl) {
      URL.revokeObjectURL(pdfPreviewUrl);
      setPdfPreviewUrl(null);
    }
    setErrorGuia(null);
    setGuiaActiva(null);
  };

  const handleDescargarGuia = async (doc: DocumentoCurricularOut) => {
    setErrorGuia(null);
    setDescargandoId(doc.documento_id);
    try {
      const blob = await obtenerBlobPdfAutenticado(doc.documento_id);
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = doc.nombre_archivo || `${doc.titulo_guia}.pdf`;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setErrorGuia(
        err instanceof Error ? err.message : 'No se pudo descargar la guía PDF.'
      );
    } finally {
      setDescargandoId(null);
    }
  };

  const ejerciciosPractica: string[] = esEstudiante
    ? [
        `¿Cuáles son las ideas más importantes de ${asignaturaActual?.nombre_asignatura || 'esta guía'}?`,
        'Dame una pista paso a paso para empezar a resolver la actividad de la guía.',
        'Hazme una pregunta de repaso sobre el contenido que subió el profesor.',
      ]
    : [
        `¿Cómo puedo ayudar a mi hijo a estudiar ${asignaturaActual?.nombre_asignatura || 'esta materia'} en casa?`,
        '¿Qué ejemplo cotidiano puedo usar para explicar el tema principal de esta guía?',
        '¿Qué preguntas le puedo hacer para comprobar si comprendió la lectura sin darle la respuesta?',
      ];

  const handleConsultarTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cursoId || !asignaturaId || !pregunta.trim()) return;

    setConsultando(true);
    setErrorConsulta(null);
    try {
      const resp = await apiService.consultarRAG({
        curso_id: cursoId,
        asignatura_id: asignaturaId,
        pregunta: pregunta.trim(),
        modo_consulta: esEstudiante ? 'ALUMNO' : 'PADRE',
      });
      setRespuestaRAG(resp);
    } catch (err) {
      setErrorConsulta(err instanceof Error ? err.message : 'Error al consultar el Tutor IA.');
    } finally {
      setConsultando(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      <header className="bg-indigo-950 text-white px-6 py-4 shadow">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-600 rounded-xl">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-base leading-tight">
                Aula Digital EdTech IA — {esEstudiante ? 'Modo Estudiante' : 'Modo Apoderado'}
              </h1>
              <p className="text-xs text-indigo-200">
                {esEstudiante
                  ? `Alias activo: ${session?.alias_infantil || session?.nombre_visible}`
                  : `Bienvenido/a, ${session?.nombre_visible}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={logout}
            className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> Cerrar Sesión
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-5 md:p-8 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {esEstudiante
                    ? 'Tutor IA Socrático (Pistas Guiadas)'
                    : 'Asesor Pedagógico "Ayúdame a Ayudar"'}
                </h2>
                <p className="text-xs text-slate-500">
                  {esEstudiante
                    ? 'Pregunta sobre tus guías de clase. El tutor te dará pistas para que descubras la respuesta.'
                    : 'Recibe orientaciones en 3 pasos basadas exclusivamente en las guías del profesor.'}
                </p>
              </div>
            </div>

            <form onSubmit={handleConsultarTutor} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Curso</label>
                  <select
                    value={cursoId}
                    onChange={(e) => setCursoId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    {cursos.map((c) => (
                      <option key={c.curso_id} value={c.curso_id}>
                        {c.nivel_basico}° Básico {c.letra_paralelo} ({c.anio_lectivo})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Asignatura
                  </label>
                  <select
                    value={asignaturaId}
                    onChange={(e) => setAsignaturaId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    {asignaturasFiltradas.map((a) => (
                      <option key={a.asignatura_id} value={a.asignatura_id}>
                        {a.nombre_asignatura} ({a.codigo_mineduc})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {esEstudiante
                    ? '¿Cuál es tu duda sobre la guía?'
                    : '¿En qué contenido quieres apoyar?'}
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder={
                    esEstudiante
                      ? 'Ej: No entiendo cuál es la idea principal de la guía...'
                      : 'Ej: ¿Cómo puedo explicarle a mi hijo los contenidos de esta guía?'
                  }
                  value={pregunta}
                  onChange={(e) => setPregunta(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <button
                type="submit"
                disabled={consultando || !asignaturaId}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-sm font-semibold flex items-center gap-2 transition"
              >
                <Send className="w-4 h-4" />
                {consultando ? 'Consultando material del profesor...' : 'Enviar Consulta al Tutor'}
              </button>
            </form>

            {errorConsulta && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                {errorConsulta}
              </div>
            )}

            {respuestaRAG && (
              <div className="mt-4 p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700">
                    <Sparkles className="w-4 h-4" />
                    Respuesta del Tutor ({respuestaRAG.guardrail_status})
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    Similitud: {respuestaRAG.similitud_coseno_max} · Motor: {respuestaRAG.motor_utilizado}
                  </span>
                </div>

                <p className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                  {respuestaRAG.respuesta_tutor}
                </p>

                {respuestaRAG.fuentes_curriculares.length > 0 && (
                  <div className="pt-3 border-t border-slate-200">
                    <p className="text-[11px] font-bold uppercase text-slate-500 mb-1.5">
                      Fuentes Curriculares Citadas:
                    </p>
                    <ul className="space-y-1 text-xs text-slate-600">
                      {respuestaRAG.fuentes_curriculares.map((f, idx) => (
                        <li key={idx} className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>
                            <strong>{f.guia}</strong> — {f.oa} (Pág. {f.pagina})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        <aside className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
              <FileText className="w-4 h-4 text-indigo-600" />
              Guías de Estudio ({docsAsignatura.length})
            </h3>

            {errorGuia && (
              <div className="mb-3 p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                {errorGuia}
              </div>
            )}

            <div className="space-y-2.5">
              {docsAsignatura.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Aún no hay guías publicadas para esta asignatura.
                </p>
              ) : (
                docsAsignatura.map((doc) => (
                  <div
                    key={doc.documento_id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2"
                  >
                    <div>
                      <p className="font-semibold text-slate-800">{doc.titulo_guia}</p>
                      <p className="text-slate-500 mt-0.5">{doc.objetivo_oa}</p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleAbrirVisorGuia(doc)}
                        className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg font-semibold flex items-center gap-1 transition"
                      >
                        <Eye className="w-3.5 h-3.5" /> Ver Guía
                      </button>
                      <button
                        type="button"
                        disabled={descargandoId === doc.documento_id}
                        onClick={() => handleDescargarGuia(doc)}
                        className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg font-semibold flex items-center gap-1 transition"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {descargandoId === doc.documento_id ? 'Descargando...' : 'Descargar PDF'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
              <Megaphone className="w-4 h-4 text-indigo-600" />
              Comunicados ({comunicados.length})
            </h3>
            <div className="space-y-2">
              {comunicados.length === 0 ? (
                <p className="text-xs text-slate-500">Sin comunicados recientes.</p>
              ) : (
                comunicados.map((com) => (
                  <div
                    key={com.comunicado_id}
                    className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-100 text-xs"
                  >
                    <p className="font-semibold text-slate-800">{com.titulo}</p>
                    <p className="text-indigo-700 font-medium mt-1">Fecha: {com.fecha_evento}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-amber-200 p-5 shadow-sm space-y-2.5">
            <h3 className="text-xs font-bold text-amber-800 uppercase flex items-center gap-1.5">
              <Lightbulb className="w-4 h-4 text-amber-500" />
              Ejercicios de Práctica
            </h3>
            <p className="text-xs text-slate-600">
              Selecciona una pregunta sugerida para practicar con el Tutor IA sobre tu guía:
            </p>
            <div className="space-y-2 pt-1">
              {ejerciciosPractica.map((sugerencia, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPregunta(sugerencia)}
                  className="w-full text-left p-2.5 rounded-xl bg-amber-50/70 hover:bg-amber-100/80 border border-amber-200 text-xs text-slate-700 transition"
                >
                  {sugerencia}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </main>

      {guiaActiva && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <span className="inline-block px-2.5 py-0.5 text-xs font-semibold rounded-full bg-indigo-50 text-indigo-700 mb-1">
                  {guiaActiva.objetivo_oa}
                </span>
                <h3 className="text-base font-bold text-slate-900">{guiaActiva.titulo_guia}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Archivo: {guiaActiva.nombre_archivo} · {(guiaActiva.peso_bytes / 1024).toFixed(1)} KB
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={descargandoId === guiaActiva.documento_id}
                  onClick={() => handleDescargarGuia(guiaActiva)}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  {descargandoId === guiaActiva.documento_id ? 'Descargando...' : 'Descargar PDF'}
                </button>
                <button
                  type="button"
                  onClick={handleCerrarVisorGuia}
                  className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition"
                  aria-label="Cerrar visor"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1 bg-slate-50">
              {cargandoPdf ? (
                <div className="h-96 flex items-center justify-center text-sm text-slate-500">
                  Cargando visor PDF...
                </div>
              ) : pdfPreviewUrl ? (
                <iframe
                  src={pdfPreviewUrl}
                  title={guiaActiva.titulo_guia}
                  className="w-full h-[65vh] rounded-xl border border-slate-200 bg-white"
                />
              ) : (
                <div className="p-6 rounded-xl bg-white border border-slate-200 text-center text-xs text-slate-500">
                  No se pudo mostrar la vista previa del PDF, pero puedes usar el botón{' '}
                  <strong>Descargar PDF</strong> para guardarlo en tu equipo.
                </div>
              )}

              {errorGuia && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                  {errorGuia}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}