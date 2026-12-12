export type RolNombre =
  | 'COORDINADOR_UTP'
  | 'DOCENTE'
  | 'DOCENTE_UTP'
  | 'ESTUDIANTE'
  | 'APODERADO';

export type RolRegistroPublico = 'ESTUDIANTE' | 'APODERADO';

export type ModoConsultaRAG = 'ALUMNO' | 'PADRE';

export type GuardrailStatus =
  | 'APROBADO'
  | 'BLOQUEADO_INJECTION'
  | 'BLOQUEADO_SIN_CONTEXTO'
  | 'BLOQUEADO_SEGURIDAD'
  | 'CONTENIDO_SOCRATICO';

export interface MensajeChatTurno {
  rol: 'USUARIO' | 'TUTOR';
  texto: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  rol_activo: RolNombre;
  usuario_id: string;
  nombre_visible: string;
  alias_infantil: string | null;
  codigo_vinculacion?: string | null;
}

export interface UsuarioRegistroPublico {
  email_login: string;
  password: string;
  nombre_visible: string;
  alias_infantil?: string | null;
  nombre_rol: RolRegistroPublico;
  curso_id?: string | null;
  codigo_vinculacion?: string | null;
  parentesco?: string | null;
}

export interface UsuarioPersonalCreate {
  email_login: string;
  password: string;
  nombre_visible: string;
}

export interface UsuarioCreate {
  email_login: string;
  password: string;
  nombre_visible: string;
  alias_infantil?: string | null;
  nombre_rol: RolNombre;
}

export interface UsuarioResumen {
  usuario_id: string;
  nombre_visible: string;
  alias_infantil: string | null;
  nombre_rol: RolNombre;
  email_login: string;
  codigo_vinculacion?: string | null;
}

export interface CursoCreate {
  nivel_basico: number;
  letra_paralelo: string;
  anio_lectivo: number;
}

export interface CursoOut extends CursoCreate {
  curso_id: string;
  docente_jefe_id: string;
}

export interface AsignaturaCreate {
  curso_id: string;
  nombre_asignatura: string;
  codigo_mineduc: string;
}

export interface AsignaturaOut extends AsignaturaCreate {
  asignatura_id: string;
  docente_id: string;
}

export interface MatriculaVinculoCreate {
  curso_id: string;
  estudiante_id: string;
  apoderado_id: string;
  parentesco: string;
}

export interface MatriculaVinculoOut extends MatriculaVinculoCreate {
  matricula_id: string;
  estudiante_nombre?: string;
  apoderado_nombre?: string;
}

export interface ComunicadoCreate {
  curso_id: string;
  titulo: string;
  fecha_evento: string;
}

export interface ComunicadoOut extends ComunicadoCreate {
  comunicado_id: string;
  docente_id?: string;
}

export interface DocumentoCurricularOut {
  documento_id: string;
  asignatura_id: string;
  titulo_guia: string;
  objetivo_oa: string;
  nombre_archivo: string;
  ruta_servidor?: string;
  peso_bytes: number;
  hash_sha256: string;
  activo_rag: boolean;
  resumen_offline?: string | null;
  total_chunks_vectorizados: number;
}

export interface FuenteCurricular {
  guia: string;
  oa: string;
  pagina: number;
  similitud: number;
}

export interface ConsultaRAGRequest {
  curso_id: string;
  asignatura_id: string;
  pregunta: string;
  modo_consulta: ModoConsultaRAG;
  historial_chat?: MensajeChatTurno[];
}

export interface ConsultaRAGResponse {
  respuesta_tutor: string;
  similitud_coseno_max: number;
  guardrail_status: GuardrailStatus | string;
  motor_utilizado: string;
  fuentes_curriculares: FuenteCurricular[];
}

export interface MetricasCursoResponse {
  curso_id: string;
  total_interacciones_procesadas: number;
  consultas_contextualizadas_exitosas: number;
  kpi_03_tasa_precision_rag_porcentaje: number;
  objetivos_aprendizaje_mas_consultados: Record<string, number>;
}