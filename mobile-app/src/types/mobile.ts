export type RolNombre =
  | 'COORDINADOR_UTP'
  | 'DOCENTE'
  | 'DOCENTE_UTP'
  | 'ESTUDIANTE'
  | 'APODERADO';

export type ModoConsulta = 'ALUMNO' | 'PADRE';

export type GuardrailStatus =
  | 'APROBADO'
  | 'BLOQUEADO_INJECTION'
  | 'BLOQUEADO_SIN_CONTEXTO'
  | 'BLOQUEADO_SEGURIDAD'
  | 'CONTENIDO_SOCRATICO';

export type EstadoConsultaOffline = 'PENDIENTE' | 'SINCRONIZADA' | 'ERROR';

export type EstadoSyncDocumento = 'SINCRONIZADO' | 'PENDIENTE' | 'ERROR';

export interface TokenResponse {
  access_token: string;
  token_type: string;
  rol_activo: RolNombre;
  usuario_id: string;
  nombre_visible: string;
  alias_infantil: string | null;
}

export interface AsignaturaMovil {
  asignatura_id: string;
  curso_id: string;
  nombre_asignatura: string;
  codigo_mineduc: string;
}

export interface DocumentoRemoto {
  documento_id: string;
  asignatura_id: string;
  titulo_guia: string;
  objetivo_oa: string;
  nombre_archivo: string;
  peso_bytes: number;
  hash_sha256: string;
  activo_rag: boolean;
  resumen_offline?: string;
}

export interface DocumentoLocal extends DocumentoRemoto {
  local_uri: string;
  estado_sync: EstadoSyncDocumento;
  actualizado_en: string;
}

export interface FuenteCurricular {
  guia: string;
  oa: string;
  pagina: number;
  similitud: number;
}

export interface ConsultaRAGResponse {
  respuesta_tutor: string;
  similitud_coseno_max: number;
  guardrail_status: GuardrailStatus;
  motor_utilizado: string;
  fuentes_curriculares: FuenteCurricular[];
}

export interface ConsultaOfflineItem {
  id_local: number;
  curso_id: string;
  asignatura_id: string;
  pregunta: string;
  modo_consulta: ModoConsulta;
  estado: EstadoConsultaOffline;
  respuesta_json: string | null;
  guardrail_status: GuardrailStatus | string | null;
  creado_en: string;
}

export interface SyncResumen {
  descargados: number;
  omitidosPorHash: number;
  consultasSincronizadas: number;
  errores: number;
  detalle: string;
}