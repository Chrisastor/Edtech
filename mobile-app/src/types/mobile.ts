export type RolUsuario =
  | 'COORDINADOR_UTP'
  | 'DOCENTE'
  | 'DOCENTE_UTP'
  | 'ESTUDIANTE'
  | 'APODERADO';

export type ModoConsulta = 'ALUMNO' | 'PADRE';

export type EstadoSincronizacion = 'PENDIENTE' | 'SINCRONIZADA' | 'ERROR';

export interface MensajeChatTurno {
  rol: 'USUARIO' | 'TUTOR';
  texto: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  rol_activo: RolUsuario;
  usuario_id: string;
  nombre_visible: string;
  alias_infantil?: string | null;
}

export interface AsignaturaMovil {
  asignatura_id: string;
  curso_id: string;
  nombre_asignatura: string;
  codigo_mineduc: string;
}

export interface DocumentoServidor {
  documento_id: string;
  asignatura_id: string;
  titulo_guia: string;
  objetivo_oa: string;
  nombre_archivo: string;
  peso_bytes: number;
  hash_sha256: string;
  activo_rag: boolean;
  resumen_offline?: string | null;
}

export type DocumentoRemoto = DocumentoServidor;

export interface DocumentoLocal extends DocumentoServidor {
  local_uri: string;
  estado_sync: 'SINCRONIZADO' | 'PENDIENTE_DESCARGA';
  actualizado_en: string;
}

export interface FuenteCurricular {
  guia: string;
  oa: string;
  pagina: number;
  similitud?: number;
}

export interface ConsultaRAGResponse {
  respuesta_tutor: string;
  similitud_coseno_max: number;
  guardrail_status: string;
  motor_utilizado: string;
  fuentes_curriculares: FuenteCurricular[];
}

export interface AyudaOfflineBase {
  guia_titulo: string;
  objetivo_oa: string;
  resumen_base: string;
  pasos_sugeridos: string[];
  pregunta_reflexion: string;
  generado_en: string;
}

export interface ConsultaOfflineItem {
  id_local: number;
  curso_id: string;
  asignatura_id: string;
  pregunta: string;
  modo_consulta: ModoConsulta;
  estado: EstadoSincronizacion;
  respuesta_json: string | null;
  ayuda_offline_json?: string | null;
  guardrail_status: string | null;
  creado_en: string;
}

export interface SyncResumen {
  guias_descargadas: number;
  guias_omitidas_sin_cambios: number;
  consultas_enviadas: number;
  consultas_con_error: number;
  timestamp: string;
}