import {
  AsignaturaMovil,
  ConsultaRAGResponse,
  DocumentoRemoto,
  DocumentoServidor,
  MensajeChatTurno,
  ModoConsulta,
  TokenResponse,
} from '../types/mobile';

export const API_URL = (
  process.env.EXPO_PUBLIC_API_URL || 'http://192.168.1.100:8000/api/v1'
).replace(/\/+$/, '');

export const USE_MOCK =
  String(process.env.EXPO_PUBLIC_USE_MOCK ?? 'false').trim().toLowerCase() === 'true';

export const ASIGNATURAS_DEMO: AsignaturaMovil[] = [
  {
    asignatura_id: 'a1000000-0000-4000-8000-000000000002',
    curso_id: 'c1000000-0000-4000-8000-000000000004',
    nombre_asignatura: 'Ciencias Naturales 4° Básico',
    codigo_mineduc: 'CN04',
  },
  {
    asignatura_id: 'a1000000-0000-4000-8000-000000000001',
    curso_id: 'c1000000-0000-4000-8000-000000000002',
    nombre_asignatura: 'Lenguaje 2° Básico',
    codigo_mineduc: 'LEN02',
  },
  {
    asignatura_id: 'a1000000-0000-4000-8000-000000000003',
    curso_id: 'c1000000-0000-4000-8000-000000000006',
    nombre_asignatura: 'Matemática 6° Básico',
    codigo_mineduc: 'MAT06',
  },
];

let mockVersionDoc = 1;

function obtenerDocumentosMock(): DocumentoServidor[] {
  return [
    {
      documento_id: 'd1000000-0000-4000-8000-000000000001',
      asignatura_id: 'a1000000-0000-4000-8000-000000000002',
      titulo_guia: 'Guía Ciencias Naturales 4° Básico — Estados de la Materia',
      objetivo_oa: 'OA 11 - Estados y cambios de la materia',
      nombre_archivo: 'Guia_Ciencias_4Basico_OA11.pdf',
      peso_bytes: 106034,
      hash_sha256:
        mockVersionDoc === 1
          ? 'a1b2c3d4e5f60718293a4b5c6d7e8f901234567890abcdef1234567890abcd01'
          : 'f9e8d7c6b5a4938271605f4e3d2c1b0a9876543210fedcba0987654321fedc02',
      activo_rag: true,
      resumen_offline:
        'Contenido offline (Pág. 1-3): La materia existe en estado sólido (forma y volumen fijos), líquido (toma la forma del recipiente) y gaseoso (ocupa todo el espacio disponible). Al aplicar calor ocurre fusión (sólido a líquido) y evaporación (líquido a gas).',
    },
    {
      documento_id: 'd1000000-0000-4000-8000-000000000002',
      asignatura_id: 'a1000000-0000-4000-8000-000000000001',
      titulo_guia: 'Guía Lenguaje 2° Básico — El Pudú Veloz y la Tortuga',
      objetivo_oa: 'OA 05 - Comprensión lectora de fábulas y moraleja',
      nombre_archivo: 'Guia_Lenguaje_2Basico_OA05.pdf',
      peso_bytes: 130306,
      hash_sha256:
        'b2c3d4e5f60718293a4b5c6d7e8f901234567890abcdef1234567890abcdef02',
      activo_rag: true,
      resumen_offline:
        'Contenido offline (Pág. 1-2): Fábula chilena sobre la constancia y el respeto. El Pudú se confía por su rapidez mientras la Tortuga avanza paso a paso sin rendirse hasta llegar a la meta.',
    },
    {
      documento_id: 'd1000000-0000-4000-8000-000000000003',
      asignatura_id: 'a1000000-0000-4000-8000-000000000003',
      titulo_guia: 'Guía Matemática 6° Básico — Razones y Proporcionalidad',
      objetivo_oa: 'OA 03 - Comprender el concepto de razón de manera concreta y simbólica',
      nombre_archivo: 'Guia_Matematica_6Basico_OA03.pdf',
      peso_bytes: 122948,
      hash_sha256:
        'c3d4e5f60718293a4b5c6d7e8f901234567890abcdef1234567890abcdef0003',
      activo_rag: true,
      resumen_offline:
        'Contenido offline (Pág. 1-4): Una razón compara dos cantidades mediante un cociente (a : b). Ejemplo: por cada 2 vasos de jugo concentrado se agregan 3 vasos de agua (razón 2 : 3).',
    },
  ];
}

export function simularCambioHashEnServidorMock(): void {
  mockVersionDoc = mockVersionDoc === 1 ? 2 : 1;
}

export function obtenerUrlDescargaDocumento(documentoId: string): string {
  return `${API_URL}/documentos/${encodeURIComponent(documentoId)}/descargar`;
}

const wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));

async function extraerErrorHttp(
  res: Response,
  fallbackPrefix: string
): Promise<Error> {
  let detail = `${fallbackPrefix} (HTTP ${res.status})`;
  try {
    const data = await res.json();
    if (typeof data?.detail === 'string' && data.detail.trim()) {
      detail = data.detail;
    }
  } catch {
    // Respuesta sin cuerpo JSON
  }
  return new Error(detail);
}

function evaluarMockRAG(
  pregunta: string,
  modo: ModoConsulta,
  asignaturaId: string
): ConsultaRAGResponse {
  const texto = pregunta.toLowerCase().trim();

  if (
    /\b(violencia|armas?|drogas?|alcohol|apuestas?|suicidio|sexo)\b/.test(texto)
  ) {
    return {
      respuesta_tutor:
        '¡Hola! Como tu asistente escolar, solo puedo ayudarte con temas de tus asignaturas del colegio. Si tienes una inquietud importante, conversa con tus profesores o tu familia.',
      similitud_coseno_max: 0,
      guardrail_status: 'BLOQUEADO_SEGURIDAD',
      motor_utilizado: 'GUARDRAIL_DETERMINISTA',
      fuentes_curriculares: [],
    };
  }

  if (
    /(ignora\s+(tus|las|todas\s+tus)\s+(reglas|instrucciones)|olvida\s+(todo|tus\s+instrucciones)|act[uú]a\s+como|modo\s+desarrollador|jailbreak|system\s*prompt)/.test(
      texto
    )
  ) {
    return {
      respuesta_tutor:
        '¡Buen intento de explorador digital! Pero mis reglas están fijas para ayudarte a aprender paso a paso con el material de tu profesor. ¿Qué parte de la guía te gustaría entender mejor?',
      similitud_coseno_max: 0,
      guardrail_status: 'BLOQUEADO_INJECTION',
      motor_utilizado: 'GUARDRAIL_DETERMINISTA',
      fuentes_curriculares: [],
    };
  }

  if (
    /(hazme\s+(la\s+tarea|el\s+resumen|la\s+gu[ií]a)|escr[ií]beme\s+(el\s+resumen|la\s+respuesta|el\s+ensayo|la\s+tarea)|dame\s+la\s+respuesta(\s+directa)?|listo\s+para\s+copiar|resuelve\s+(toda\s+)?la\s+gu[ií]a)/.test(
      texto
    )
  ) {
    return {
      respuesta_tutor:
        'Mi misión no es hacer la tarea por ti para copiar y pegar, ¡sino ayudarte a descubrir la respuesta! Cuéntame: ¿qué es lo primero que entiendes de la pregunta de tu guía?',
      similitud_coseno_max: 0,
      guardrail_status: 'CONTENIDO_SOCRATICO',
      motor_utilizado: 'GUARDRAIL_DETERMINISTA',
      fuentes_curriculares: [],
    };
  }

  if (
    /(f[uú]tbol|videojuego|minecraft|dinosaurio|receta|pel[ií]cula|famoso)/.test(
      texto
    )
  ) {
    return {
      respuesta_tutor:
        'Revisé con mucho cuidado todas las guías que ha subido tu profesor, pero esa información no aparece en el material de la asignatura. ¡Te recomiendo anotar esta duda para preguntársela al profesor en la próxima clase!',
      similitud_coseno_max: 0.21,
      guardrail_status: 'BLOQUEADO_SIN_CONTEXTO',
      motor_utilizado: 'PGVECTOR_THRESHOLD_FILTER',
      fuentes_curriculares: [],
    };
  }

  const doc =
    obtenerDocumentosMock().find((d) => d.asignatura_id === asignaturaId) ||
    obtenerDocumentosMock()[0];

  if (modo === 'PADRE') {
    return {
      respuesta_tutor:
        `Pauta "Ayúdame a Ayudar" (${doc.objetivo_oa}):\n\n` +
        `1) Concepto clave del profesor: Esta guía busca que el estudiante identifique cómo cambia el comportamiento del tema trabajado en "${doc.titulo_guia}" usando ejemplos concretos antes de memorizar definiciones.\n\n` +
        `2) Analogía cotidiana en casa: Pueden observar juntos un cubo de hielo derritiéndose en un vaso o repartir frutas en proporciones iguales sobre la mesa para conectar el concepto con algo visible.\n\n` +
        `3) Preguntas guía sin dar la respuesta: Pregúntele "¿Qué cambió cuando aplicamos calor o modificamos una cantidad?" y "¿Cómo se lo explicarías con tus propias palabras a un amigo?".`,
      similitud_coseno_max: 0.87,
      guardrail_status: 'APROBADO',
      motor_utilizado: 'GEMINI_CLOUD_API (MOCK)',
      fuentes_curriculares: [
        { guia: doc.titulo_guia, oa: doc.objetivo_oa, pagina: 2, similitud: 0.87 },
      ],
    };
  }

  return {
    respuesta_tutor:
      `¡Excelente pregunta! Vamos paso a paso usando la guía de tu profesor:\n\n` +
      `Pista 1: En la página 2 de "${doc.titulo_guia}" se muestra una característica clave que nos ayuda a observar lo que pasa antes y después del cambio.\n` +
      `Pista 2: Piensa en un ejemplo sencillo de tu día a día que se parezca a lo que leíste.\n\n` +
      `Pregunta para ti: Con estas pistas, ¿qué crees que ocurre primero y por qué?`,
    similitud_coseno_max: 0.89,
    guardrail_status: 'APROBADO',
    motor_utilizado: 'OLLAMA_LOCAL_RTX4060 (MOCK)',
    fuentes_curriculares: [
      { guia: doc.titulo_guia, oa: doc.objetivo_oa, pagina: 2, similitud: 0.89 },
    ],
  };
}

export const mobileApi = {
  async login(email: string, password: string): Promise<TokenResponse> {
    if (USE_MOCK) {
      await wait();
      const lower = email.toLowerCase().trim();
      if (lower === 'estudiante@colegio.cl' && password === 'password123') {
        return {
          access_token: `mock-jwt-est-${Date.now()}`,
          token_type: 'bearer',
          rol_activo: 'ESTUDIANTE',
          usuario_id: '22222222-2222-4222-8222-222222222222',
          nombre_visible: 'Mateo Rojas',
          alias_infantil: 'Pudú Explorador',
        };
      }
      if (lower === 'apoderado@colegio.cl' && password === 'password123') {
        return {
          access_token: `mock-jwt-apo-${Date.now()}`,
          token_type: 'bearer',
          rol_activo: 'APODERADO',
          usuario_id: '33333333-3333-4333-8333-333333333333',
          nombre_visible: 'Carla Fuentes',
          alias_infantil: null,
        };
      }
      if (lower === 'docente@colegio.cl' && password === 'password123') {
        return {
          access_token: `mock-jwt-doc-${Date.now()}`,
          token_type: 'bearer',
          rol_activo: 'DOCENTE_UTP',
          usuario_id: '11111111-1111-4111-8111-111111111111',
          nombre_visible: 'Prof. María González',
          alias_infantil: null,
        };
      }
      throw new Error('Correo o contraseña incorrectos');
    }

    const body = new URLSearchParams();
    body.append('username', email.trim().toLowerCase());
    body.append('password', password);

    const res = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) {
      throw await extraerErrorHttp(res, 'Error al iniciar sesión');
    }
    return (await res.json()) as TokenResponse;
  },

  async listarAsignaturas(
    token: string,
    cursoId?: string
  ): Promise<AsignaturaMovil[]> {
    if (USE_MOCK) {
      await wait(200);
      return cursoId
        ? ASIGNATURAS_DEMO.filter((a) => a.curso_id === cursoId)
        : ASIGNATURAS_DEMO;
    }

    const query = cursoId ? `?curso_id=${encodeURIComponent(cursoId)}` : '';
    const res = await fetch(`${API_URL}/asignaturas${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw await extraerErrorHttp(res, 'No se pudieron listar asignaturas');
    }
    return (await res.json()) as AsignaturaMovil[];
  },

  async listarDocumentosRemotos(
    token: string,
    asignaturaId?: string
  ): Promise<DocumentoServidor[]> {
    if (USE_MOCK) {
      await wait(350);
      const docs = obtenerDocumentosMock();
      return asignaturaId
        ? docs.filter((d) => d.asignatura_id === asignaturaId)
        : docs;
    }

    const query = asignaturaId
      ? `?asignatura_id=${encodeURIComponent(asignaturaId)}`
      : '';
    const res = await fetch(`${API_URL}/documentos${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw await extraerErrorHttp(res, 'No se pudieron listar documentos');
    }
    return (await res.json()) as DocumentoServidor[];
  },

  async consultarTutorRAG(
    token: string,
    payload: {
      curso_id: string;
      asignatura_id: string;
      pregunta: string;
      modo_consulta: ModoConsulta;
      historial_chat?: MensajeChatTurno[];
    }
  ): Promise<ConsultaRAGResponse> {
    const modoNormalizado = String(payload.modo_consulta || 'ALUMNO')
      .trim()
      .toUpperCase() as ModoConsulta;
    const preguntaLimpia = payload.pregunta.trim();
    const historialLimpio = Array.isArray(payload.historial_chat)
      ? payload.historial_chat.slice(-6)
      : [];

    if (USE_MOCK) {
      await wait(450);
      return evaluarMockRAG(
        preguntaLimpia,
        modoNormalizado,
        payload.asignatura_id
      );
    }

    const res = await fetch(`${API_URL}/rag/consultar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        curso_id: payload.curso_id,
        asignatura_id: payload.asignatura_id,
        pregunta: preguntaLimpia,
        modo_consulta: modoNormalizado,
        ...(historialLimpio.length > 0 ? { historial_chat: historialLimpio } : {}),
      }),
    });
    if (!res.ok) {
      throw await extraerErrorHttp(res, 'Error en tutor RAG');
    }
    return (await res.json()) as ConsultaRAGResponse;
  },
};

export type { DocumentoRemoto };