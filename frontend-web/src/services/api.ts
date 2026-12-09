const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  "http://localhost:8000/api/v1";

export const USE_MOCK = import.meta.env.VITE_USE_MOCK === "true";

const TOKEN_STORAGE_KEY = "edtech_jwt_token";
const SESSION_STORAGE_KEY = "edtech_session";

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

let onUnauthorizedHandler: (() => void) | null = null;

export function setOnUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveAuthSession(token: string, sessionData: unknown): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sessionData));
  } catch {
    // Evita fallos si el almacenamiento está restringido
  }
}

export function clearAuthSession(): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Evita fallos si el almacenamiento está restringido
  }
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (response.status === 401) {
    clearAuthSession();
    if (onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
  }

  if (!response.ok) {
    let detail = `Error HTTP ${response.status}`;
    try {
      const errorBody = await response.json();
      if (typeof errorBody?.detail === "string") {
        detail = errorBody.detail;
      }
    } catch {
      // Respuesta sin cuerpo JSON válido
    }
    throw new ApiError(response.status, detail);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers);

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const isFormData = options.body instanceof FormData;
  const isUrlEncoded = options.body instanceof URLSearchParams;

  if (!isFormData && !isUrlEncoded && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  return handleResponse<T>(response);
}

export interface LoginSessionResponse {
  access_token: string;
  token_type: string;
  rol_activo: "DOCENTE_UTP" | "ESTUDIANTE" | "APODERADO";
  usuario_id: string;
  nombre_visible: string;
  alias_infantil: string | null;
}

export const apiService = {
  isMockEnabled: (): boolean => USE_MOCK,

  async login(email: string, password: string): Promise<LoginSessionResponse> {
    const formBody = new URLSearchParams();
    formBody.set("username", email.trim().toLowerCase());
    formBody.set("password", password);

    const data = await request<LoginSessionResponse>("/auth/login", {
      method: "POST",
      body: formBody,
    });

    saveAuthSession(data.access_token, data);
    return data;
  },

  async registrarUsuario(payload: {
    email_login: string;
    password: string;
    nombre_visible: string;
    alias_infantil?: string | null;
    nombre_rol: "ESTUDIANTE" | "APODERADO";
  }): Promise<LoginSessionResponse> {
    const data = await request<LoginSessionResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        email_login: payload.email_login.trim().toLowerCase(),
        nombre_rol: payload.nombre_rol.trim().toUpperCase(),
      }),
    });

    saveAuthSession(data.access_token, data);
    return data;
  },

  async register(payload: {
    email_login: string;
    password: string;
    nombre_visible: string;
    alias_infantil?: string | null;
    nombre_rol: "ESTUDIANTE" | "APODERADO";
  }): Promise<LoginSessionResponse> {
    return this.registrarUsuario(payload);
  },

  async crearDocente(payload: {
    email_login: string;
    password: string;
    nombre_visible: string;
  }): Promise<LoginSessionResponse> {
    return request<LoginSessionResponse>("/auth/docentes", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        email_login: payload.email_login.trim().toLowerCase(),
      }),
    });
  },

  listarCursos() {
    return request<
      Array<{
        curso_id: string;
        nivel_basico: number;
        letra_paralelo: string;
        anio_lectivo: number;
        docente_jefe_id: string;
      }>
    >("/cursos");
  },

  crearCurso(payload: {
    nivel_basico: number;
    letra_paralelo: string;
    anio_lectivo: number;
  }) {
    return request<{
      curso_id: string;
      nivel_basico: number;
      letra_paralelo: string;
      anio_lectivo: number;
      docente_jefe_id: string;
    }>("/cursos", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        letra_paralelo: payload.letra_paralelo.trim().toUpperCase(),
      }),
    });
  },

  listarAsignaturas(cursoId?: string) {
    const query = cursoId ? `?curso_id=${encodeURIComponent(cursoId)}` : "";
    return request<
      Array<{
        asignatura_id: string;
        curso_id: string;
        nombre_asignatura: string;
        codigo_mineduc: string;
        docente_id: string;
      }>
    >(`/asignaturas${query}`);
  },

  crearAsignatura(payload: {
    curso_id: string;
    nombre_asignatura: string;
    codigo_mineduc: string;
  }) {
    return request<{
      asignatura_id: string;
      curso_id: string;
      nombre_asignatura: string;
      codigo_mineduc: string;
      docente_id: string;
    }>("/asignaturas", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        codigo_mineduc: payload.codigo_mineduc.trim().toUpperCase(),
      }),
    });
  },

  listarMatriculas(cursoId?: string) {
    const query = cursoId ? `?curso_id=${encodeURIComponent(cursoId)}` : "";
    return request<
      Array<{
        matricula_id: string;
        curso_id: string;
        estudiante_id: string;
      }>
    >(`/matriculas-vinculo${query}`);
  },

  matricularYVincularApoderado(payload: {
    curso_id: string;
    estudiante_id: string;
    apoderado_id: string;
    parentesco?: string;
  }) {
    return request<{ mensaje: string }>("/matriculas-vinculo", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        parentesco: payload.parentesco?.trim() || "Apoderado Titular",
      }),
    });
  },

  listarComunicados(cursoId?: string) {
    const query = cursoId ? `?curso_id=${encodeURIComponent(cursoId)}` : "";
    return request<
      Array<{
        comunicado_id: string;
        curso_id: string;
        docente_id: string;
        titulo: string;
        fecha_evento: string;
      }>
    >(`/comunicados${query}`);
  },

  publicarComunicado(payload: {
    curso_id: string;
    titulo: string;
    fecha_evento: string;
  }) {
    return request<{ mensaje: string; comunicado_id: string }>("/comunicados", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  listarDocumentos(asignaturaId?: string) {
    const query = asignaturaId
      ? `?asignatura_id=${encodeURIComponent(asignaturaId)}`
      : "";
    return request<
      Array<{
        documento_id: string;
        asignatura_id: string;
        titulo_guia: string;
        objetivo_oa: string;
        nombre_archivo: string;
        peso_bytes: number;
        hash_sha256: string;
        activo_rag: boolean;
        total_chunks_vectorizados: number;
      }>
    >(`/documentos${query}`);
  },

  subirYVectorizarPDF(params: {
    asignaturaId: string;
    tituloGuia: string;
    objetivoOa: string;
    archivoPdf: File;
    activoRag?: boolean;
  }) {
    if (!params.archivoPdf || params.archivoPdf.size === 0) {
      throw new Error("Debes seleccionar un archivo PDF válido y no vacío.");
    }

    const formData = new FormData();
    formData.append("asignatura_id", params.asignaturaId);
    formData.append("titulo_guia", params.tituloGuia.trim());
    formData.append("objetivo_oa", params.objetivoOa.trim());
    formData.append("activo_rag", String(params.activoRag ?? true));
    formData.append("archivo_pdf", params.archivoPdf);

    return request<{
      documento_id: string;
      asignatura_id: string;
      titulo_guia: string;
      objetivo_oa: string;
      nombre_archivo: string;
      peso_bytes: number;
      hash_sha256: string;
      activo_rag: boolean;
      total_chunks_vectorizados: number;
    }>("/documentos/subir-y-vectorizar", {
      method: "POST",
      body: formData,
    });
  },

  consultarRAG(payload: {
    curso_id: string;
    asignatura_id: string;
    pregunta: string;
    modo_consulta: "ALUMNO" | "PADRE";
  }) {
    return request<{
      respuesta_tutor: string;
      similitud_coseno_max: number;
      guardrail_status: string;
      motor_utilizado: string;
      fuentes_curriculares: Array<{
        guia: string;
        oa: string;
        pagina: number;
        similitud: number;
      }>;
    }>("/rag/consultar", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  obtenerMetricasCurso(cursoId: string) {
    return request<{
      curso_id: string;
      total_interacciones_procesadas: number;
      consultas_contextualizadas_exitosas: number;
      kpi_03_tasa_precision_rag_porcentaje: number;
      objetivos_aprendizaje_mas_consultados: Record<string, number>;
    }>(`/rag/metricas-curso/${encodeURIComponent(cursoId)}`);
  },
};