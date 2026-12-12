const rawBaseUrl =
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:8000/api/v1';

const API_BASE_URL = String(rawBaseUrl).replace(/\/+$/, '');

export const USE_MOCK =
  String(import.meta.env.VITE_USE_MOCK ?? 'false').toLowerCase() === 'true';

const SESSION_STORAGE_KEY = 'edtech_session';
const TOKEN_STORAGE_KEY = 'edtech_access_token';

export const UTP_CLOSED_AT_KEY = 'edtech_utp_closed_at';
export const UTP_LAST_SEEN_KEY = 'edtech_utp_last_seen';
export const UTP_OPEN_TABS_KEY = 'edtech_utp_open_tabs';
export const UTP_WINDOW_CLOSE_TIMEOUT_MS = 3 * 60 * 1000;

const DEFAULT_TIMEOUT_MS = 15000;
const HEAVY_TIMEOUT_MS = 90000;

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

export type RolActivo =
  | 'COORDINADOR_UTP'
  | 'DOCENTE'
  | 'DOCENTE_UTP'
  | 'ESTUDIANTE'
  | 'APODERADO';

export interface LoginSessionResponse {
  access_token: string;
  token_type: string;
  rol_activo: RolActivo;
  usuario_id: string;
  nombre_visible: string;
  alias_infantil: string | null;
  codigo_vinculacion?: string | null;
}

export interface DocumentoCurricularResponse {
  documento_id: string;
  asignatura_id: string;
  titulo_guia: string;
  objetivo_oa: string;
  nombre_archivo: string;
  peso_bytes: number;
  hash_sha256: string;
  activo_rag: boolean;
  resumen_offline?: string;
  total_chunks_vectorizados: number;
}

export interface MensajeChatTurnoApi {
  rol: 'USUARIO' | 'TUTOR';
  texto: string;
}

type UnauthorizedCallback = () => void;

let onUnauthorizedHandler: UnauthorizedCallback | null = null;

export function setOnUnauthorizedHandler(
  handler: UnauthorizedCallback | null
): void {
  onUnauthorizedHandler = handler;
}

function isTokenExpired(token: string): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;

    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');

    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );

    const payload = JSON.parse(jsonPayload) as { exp?: number };

    if (!payload.exp) return false;

    return Date.now() >= payload.exp * 1000;
  } catch {
    return false;
  }
}

export function isUtpClosedSessionExpired(): boolean {
  try {
    const rawSession = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!rawSession) return false;

    const parsed = JSON.parse(rawSession) as Partial<LoginSessionResponse>;

    if (parsed.rol_activo !== 'COORDINADOR_UTP') return false;

    const now = Date.now();

    const closedAtRaw = localStorage.getItem(UTP_CLOSED_AT_KEY);

    if (closedAtRaw) {
      const closedAt = Number(closedAtRaw);

      if (
        !Number.isNaN(closedAt) &&
        now - closedAt > UTP_WINDOW_CLOSE_TIMEOUT_MS
      ) {
        return true;
      }
    }

    const lastSeenRaw = localStorage.getItem(UTP_LAST_SEEN_KEY);

    if (lastSeenRaw) {
      const lastSeen = Number(lastSeenRaw);

      if (
        !Number.isNaN(lastSeen) &&
        now - lastSeen > UTP_WINDOW_CLOSE_TIMEOUT_MS
      ) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

export function saveAuthSession(
  token: string,
  sessionData?: LoginSessionResponse
): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);

    if (sessionData) {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sessionData));

      if (sessionData.rol_activo === 'COORDINADOR_UTP') {
        localStorage.removeItem(UTP_CLOSED_AT_KEY);
        localStorage.setItem(UTP_LAST_SEEN_KEY, String(Date.now()));
      }
    }
  } catch {
    // Ignora errores de cuota o modo privado.
  }
}

export function clearAuthSession(): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(SESSION_STORAGE_KEY);
    localStorage.removeItem(UTP_CLOSED_AT_KEY);
    localStorage.removeItem(UTP_LAST_SEEN_KEY);
    localStorage.removeItem(UTP_OPEN_TABS_KEY);
  } catch {
    // Ignora errores de almacenamiento.
  }
}

export function getAuthToken(): string | null {
  try {
    if (isUtpClosedSessionExpired()) {
      clearAuthSession();
      return null;
    }

    const directToken = localStorage.getItem(TOKEN_STORAGE_KEY);

    if (directToken) {
      if (isTokenExpired(directToken)) {
        clearAuthSession();
        return null;
      }

      return directToken;
    }

    const rawSession = localStorage.getItem(SESSION_STORAGE_KEY);

    if (!rawSession) return null;

    const parsed = JSON.parse(rawSession) as Partial<LoginSessionResponse>;

    if (!parsed.access_token) return null;

    if (isTokenExpired(parsed.access_token)) {
      clearAuthSession();
      return null;
    }

    return parsed.access_token;
  } catch {
    return null;
  }
}

interface RequestOptions extends RequestInit {
  skipAuth?: boolean;
  timeoutMs?: number;
}

async function parseErrorDetail(response: Response): Promise<string> {
  try {
    const data = await response.json();

    if (typeof data?.detail === 'string') {
      return data.detail;
    }

    if (Array.isArray(data?.detail)) {
      return data.detail
        .map((item: { msg?: string; loc?: unknown[] }) => {
          const campo = Array.isArray(item.loc)
            ? item.loc[item.loc.length - 1]
            : '';

          return campo
            ? `${campo}: ${item.msg}`
            : item.msg || JSON.stringify(item);
        })
        .join(' | ');
    }

    if (typeof data?.message === 'string') {
      return data.message;
    }
  } catch {
    // La respuesta no contiene JSON.
  }

  return `Error HTTP ${response.status} (${response.statusText || 'Fallo en la solicitud'})`;
}

async function request<T>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const {
    skipAuth = false,
    headers,
    body,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    ...rest
  } = options;

  const finalHeaders = new Headers(headers || {});

  if (
    body !== undefined &&
    !(body instanceof FormData) &&
    !(body instanceof URLSearchParams) &&
    !finalHeaders.has('Content-Type')
  ) {
    finalHeaders.set('Content-Type', 'application/json');
  }

  if (!skipAuth) {
    const token = getAuthToken();

    if (token) {
      finalHeaders.set('Authorization', `Bearer ${token}`);
    } else if (onUnauthorizedHandler) {
      onUnauthorizedHandler();

      throw new ApiError(
        401,
        'La sesión UTP expiró tras cerrar la ventana por más de 3 minutos.'
      );
    }
  }

  const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const controller = new AbortController();

  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;

  try {
    response = await fetch(url, {
      ...rest,
      headers: finalHeaders,
      body,
      signal: controller.signal,
    });
  } catch (err) {
    window.clearTimeout(timer);

    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        408,
        'La solicitud tardó demasiado tiempo en responder.'
      );
    }

    throw new ApiError(
      0,
      `No se pudo conectar con el servidor (${API_BASE_URL}). Verifica que FastAPI esté activo.`
    );
  } finally {
    window.clearTimeout(timer);
  }

  if (!response.ok) {
    const detail = await parseErrorDetail(response);

    if (response.status === 401 && !skipAuth) {
      clearAuthSession();

      if (onUnauthorizedHandler) {
        onUnauthorizedHandler();
      }
    }

    throw new ApiError(response.status, detail);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const apiService = {
  async login(
    email: string,
    password: string
  ): Promise<LoginSessionResponse> {
    const formBody = new URLSearchParams();

    formBody.append('username', email.trim().toLowerCase());
    formBody.append('password', password);

    const data = await request<LoginSessionResponse>('/auth/login', {
      method: 'POST',
      skipAuth: true,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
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
    nombre_rol: 'ESTUDIANTE' | 'APODERADO';
    curso_id?: string | null;
    codigo_vinculacion?: string | null;
    parentesco?: string | null;
  }): Promise<LoginSessionResponse> {
    const data = await request<LoginSessionResponse>('/auth/register', {
      method: 'POST',
      skipAuth: true,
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
    nombre_rol: 'ESTUDIANTE' | 'APODERADO';
    curso_id?: string | null;
    codigo_vinculacion?: string | null;
    parentesco?: string | null;
  }): Promise<LoginSessionResponse> {
    return this.registrarUsuario(payload);
  },

  listarDocentes() {
    return request<
      Array<{
        usuario_id: string;
        email_login: string;
        nombre_visible: string;
        nombre_rol: 'DOCENTE' | 'DOCENTE_UTP';
      }>
    >('/auth/docentes');
  },

  crearDocente(payload: {
    email_login: string;
    password: string;
    nombre_visible: string;
  }): Promise<LoginSessionResponse> {
    return request<LoginSessionResponse>('/auth/docentes', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        email_login: payload.email_login.trim().toLowerCase(),
      }),
    });
  },

  actualizarDocente(
    docenteId: string,
    payload: {
      email_login: string;
      nombre_visible: string;
      password?: string;
    }
  ) {
    return request<{
      usuario_id: string;
      email_login: string;
      nombre_visible: string;
      nombre_rol: 'DOCENTE' | 'DOCENTE_UTP';
    }>(`/auth/docentes/${encodeURIComponent(docenteId)}`, {
      method: 'PUT',
      body: JSON.stringify({
        nombre_visible: payload.nombre_visible.trim(),
        email_login: payload.email_login.trim().toLowerCase(),
        ...(payload.password && payload.password.trim()
          ? { password: payload.password.trim() }
          : {}),
      }),
    });
  },

  eliminarDocente(docenteId: string) {
    return request<void>(
      `/auth/docentes/${encodeURIComponent(docenteId)}`,
      { method: 'DELETE' }
    );
  },

  crearCoordinadorUTP(
    payload: {
      email_login: string;
      password: string;
      nombre_visible: string;
    },
    provisionSecret: string
  ): Promise<LoginSessionResponse> {
    return request<LoginSessionResponse>('/auth/coordinadores-utp', {
      method: 'POST',
      headers: {
        'X-UTP-Provision-Key': provisionSecret.trim(),
      },
      body: JSON.stringify({
        ...payload,
        email_login: payload.email_login.trim().toLowerCase(),
      }),
    });
  },

  logout(): void {
    clearAuthSession();
  },

  listarCursosPublicos() {
    return request<
      Array<{
        curso_id: string;
        nivel_basico: number;
        letra_paralelo: string;
        anio_lectivo: number;
        docente_jefe_id: string;
      }>
    >('/cursos/catalogo-publico', { skipAuth: true });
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
    >('/cursos');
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
    }>('/cursos', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        letra_paralelo: payload.letra_paralelo.trim().toUpperCase(),
      }),
    });
  },

  actualizarCurso(
    cursoId: string,
    payload: {
      nivel_basico: number;
      letra_paralelo: string;
      anio_lectivo: number;
    }
  ) {
    return request<{
      curso_id: string;
      nivel_basico: number;
      letra_paralelo: string;
      anio_lectivo: number;
      docente_jefe_id: string;
    }>(`/cursos/${encodeURIComponent(cursoId)}`, {
      method: 'PUT',
      body: JSON.stringify({
        ...payload,
        letra_paralelo: payload.letra_paralelo.trim().toUpperCase(),
      }),
    });
  },

  eliminarCurso(cursoId: string) {
    return request<void>(`/cursos/${encodeURIComponent(cursoId)}`, {
      method: 'DELETE',
    });
  },

  listarAsignaturas(cursoId?: string) {
    const query = cursoId ? `?curso_id=${encodeURIComponent(cursoId)}` : '';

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
    }>('/asignaturas', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        codigo_mineduc: payload.codigo_mineduc.trim().toUpperCase(),
      }),
    });
  },

  actualizarAsignatura(
    asignaturaId: string,
    payload: {
      curso_id: string;
      nombre_asignatura: string;
      codigo_mineduc: string;
    }
  ) {
    return request<{
      asignatura_id: string;
      curso_id: string;
      nombre_asignatura: string;
      codigo_mineduc: string;
      docente_id: string;
    }>(`/asignaturas/${encodeURIComponent(asignaturaId)}`, {
      method: 'PUT',
      body: JSON.stringify({
        ...payload,
        codigo_mineduc: payload.codigo_mineduc.trim().toUpperCase(),
      }),
    });
  },

  eliminarAsignatura(asignaturaId: string) {
    return request<void>(
      `/asignaturas/${encodeURIComponent(asignaturaId)}`,
      { method: 'DELETE' }
    );
  },

  listarDirectorioEscolar() {
    return request<
      Array<{
        usuario_id: string;
        email_login: string;
        nombre_rol: 'ESTUDIANTE' | 'APODERADO';
        nombre_visible: string;
        alias_infantil: string | null;
        codigo_vinculacion: string | null;
      }>
    >('/usuarios/directorio-escolar');
  },

  listarMatriculas(cursoId?: string) {
    const query = cursoId ? `?curso_id=${encodeURIComponent(cursoId)}` : '';

    return request<
      Array<{
        matricula_id: string;
        curso_id: string;
        estudiante_id: string;
        apoderado_id: string;
        parentesco: string;
      }>
    >(`/matriculas-vinculo${query}`);
  },

  matricularYVincularApoderado(payload: {
    curso_id: string;
    estudiante_id: string;
    apoderado_id: string;
    parentesco?: string;
  }) {
    return request<{ mensaje: string }>('/matriculas-vinculo', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        parentesco: payload.parentesco?.trim() || 'Apoderado Titular',
      }),
    });
  },

  listarComunicados(cursoId?: string) {
    const query = cursoId ? `?curso_id=${encodeURIComponent(cursoId)}` : '';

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
    return request<{ mensaje: string; comunicado_id: string }>(
      '/comunicados',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  eliminarComunicado(comunicadoId: string) {
    return request<void>(
      `/comunicados/${encodeURIComponent(comunicadoId)}`,
      { method: 'DELETE' }
    );
  },

  listarDocumentos(filtros?: {
    cursoId?: string;
    asignaturaId?: string;
    q?: string;
    soloActivos?: boolean;
    limit?: number;
    offset?: number;
  }) {
    const params = new URLSearchParams();
    if (filtros?.cursoId) params.set('curso_id', filtros.cursoId);
    if (filtros?.asignaturaId) params.set('asignatura_id', filtros.asignaturaId);
    if (filtros?.q?.trim()) params.set('q', filtros.q.trim());
    if (typeof filtros?.soloActivos === 'boolean') {
      params.set('solo_activos', String(filtros.soloActivos));
    }
    if (typeof filtros?.limit === 'number') {
      params.set('limit', String(filtros.limit));
    }
    if (typeof filtros?.offset === 'number') {
      params.set('offset', String(filtros.offset));
    }

    const query = params.toString();
    return request<DocumentoCurricularResponse[]>(
      `/documentos${query ? `?${query}` : ''}`
    );
  },

  obtenerDocumento(documentoId: string) {
    return request<DocumentoCurricularResponse>(
      `/documentos/${encodeURIComponent(documentoId)}`
    );
  },

  actualizarDocumento(
    documentoId: string,
    payload: {
      titulo_guia?: string;
      objetivo_oa?: string;
      activo_rag?: boolean;
    }
  ) {
    return request<DocumentoCurricularResponse>(
      `/documentos/${encodeURIComponent(documentoId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  },

  eliminarDocumento(documentoId: string) {
    return request<void>(
      `/documentos/${encodeURIComponent(documentoId)}`,
      {
        method: 'DELETE',
      }
    );
  },

  subirYVectorizarPDF(params: {
    asignaturaId: string;
    tituloGuia: string;
    objetivoOa: string;
    archivoPdf: File;
    activoRag?: boolean;
  }) {
    if (!params.archivoPdf || params.archivoPdf.size === 0) {
      throw new Error(
        'Debes seleccionar un archivo PDF válido y no vacío.'
      );
    }

    const nombre = params.archivoPdf.name.toLowerCase();

    if (!nombre.endsWith('.pdf')) {
      throw new Error('Solo se permiten documentos con extensión .pdf.');
    }

    const formData = new FormData();

    formData.append('asignatura_id', params.asignaturaId);
    formData.append('titulo_guia', params.tituloGuia.trim());
    formData.append('objetivo_oa', params.objetivoOa.trim());
    formData.append('activo_rag', String(params.activoRag ?? true));
    formData.append('archivo_pdf', params.archivoPdf);

    return request<DocumentoCurricularResponse>(
      '/documentos/subir-y-vectorizar',
      {
        method: 'POST',
        body: formData,
        timeoutMs: HEAVY_TIMEOUT_MS,
      }
    );
  },

  consultarRAG(payload: {
    curso_id: string;
    asignatura_id: string;
    pregunta: string;
    modo_consulta: 'ALUMNO' | 'PADRE';
    historial_chat?: MensajeChatTurnoApi[];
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
    }>('/rag/consultar', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: HEAVY_TIMEOUT_MS,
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