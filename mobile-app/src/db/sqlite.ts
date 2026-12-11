import * as SQLite from 'expo-sqlite';
import {
  AsignaturaMovil,
  ConsultaOfflineItem,
  ConsultaRAGResponse,
  DocumentoLocal,
  ModoConsulta,
  TokenResponse,
} from '../types/mobile';

const DB_NAME = 'edtech_offline_v1.db';
let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync(DB_NAME);
  }
  return dbPromise;
}

export async function initDatabase(): Promise<void> {
  const db = await getDb();
  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS sesion_jwt_local (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      access_token TEXT NOT NULL,
      token_type TEXT NOT NULL,
      rol_activo TEXT NOT NULL,
      usuario_id TEXT NOT NULL,
      nombre_visible TEXT NOT NULL,
      alias_infantil TEXT
    );

    CREATE TABLE IF NOT EXISTS cache_documentos_locales (
      documento_id TEXT PRIMARY KEY NOT NULL,
      asignatura_id TEXT NOT NULL,
      titulo_guia TEXT NOT NULL,
      objetivo_oa TEXT NOT NULL,
      nombre_archivo TEXT NOT NULL,
      peso_bytes INTEGER NOT NULL,
      hash_sha256 TEXT NOT NULL,
      activo_rag INTEGER NOT NULL DEFAULT 1,
      resumen_offline TEXT,
      local_uri TEXT NOT NULL,
      estado_sync TEXT NOT NULL DEFAULT 'SINCRONIZADO',
      actualizado_en TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cola_consultas_offline (
      id_local INTEGER PRIMARY KEY AUTOINCREMENT,
      curso_id TEXT NOT NULL,
      asignatura_id TEXT NOT NULL,
      pregunta TEXT NOT NULL,
      modo_consulta TEXT NOT NULL,
      estado TEXT NOT NULL DEFAULT 'PENDIENTE',
      respuesta_json TEXT,
      ayuda_offline_json TEXT,
      guardrail_status TEXT,
      creado_en TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cache_asignaturas_locales (
      asignatura_id TEXT PRIMARY KEY NOT NULL,
      curso_id TEXT NOT NULL,
      nombre_asignatura TEXT NOT NULL,
      codigo_mineduc TEXT NOT NULL
    );
  `);

  // Migración segura si la tabla ya existía sin ayuda_offline_json
  try {
    await db.execAsync(
      `ALTER TABLE cola_consultas_offline ADD COLUMN ayuda_offline_json TEXT;`
    );
  } catch {
    // La columna ya existe
  }
}

// --- 1. SESIÓN LOCAL (sesion_jwt_local) ---
export async function guardarSesionLocal(sesion: TokenResponse): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO sesion_jwt_local
      (id, access_token, token_type, rol_activo, usuario_id, nombre_visible, alias_infantil)
     VALUES (1, ?, ?, ?, ?, ?, ?)`,
    [
      sesion.access_token,
      sesion.token_type || 'bearer',
      sesion.rol_activo,
      sesion.usuario_id,
      sesion.nombre_visible,
      sesion.alias_infantil ?? null,
    ]
  );
}

export async function obtenerSesionLocal(): Promise<TokenResponse | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<TokenResponse>(
    `SELECT access_token, token_type, rol_activo, usuario_id, nombre_visible, alias_infantil
     FROM sesion_jwt_local WHERE id = 1`
  );
  if (!row || !row.access_token) {
    return null;
  }
  return row;
}

export async function borrarSesionLocal(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM sesion_jwt_local');
}

// --- 2. CACHÉ DE GUÍAS (cache_documentos_locales) ---
export async function obtenerDocumentosLocales(): Promise<DocumentoLocal[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<
    Omit<DocumentoLocal, 'activo_rag'> & { activo_rag: number }
  >(`SELECT * FROM cache_documentos_locales ORDER BY actualizado_en DESC`);

  return rows.map((r) => ({
    ...r,
    activo_rag: Boolean(r.activo_rag),
  }));
}

export async function upsertDocumentoLocal(doc: DocumentoLocal): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO cache_documentos_locales
      (documento_id, asignatura_id, titulo_guia, objetivo_oa, nombre_archivo, peso_bytes,
       hash_sha256, activo_rag, resumen_offline, local_uri, estado_sync, actualizado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      doc.documento_id,
      doc.asignatura_id,
      doc.titulo_guia,
      doc.objetivo_oa,
      doc.nombre_archivo,
      Number(doc.peso_bytes) || 0,
      doc.hash_sha256,
      doc.activo_rag ? 1 : 0,
      doc.resumen_offline ?? '',
      doc.local_uri,
      doc.estado_sync,
      doc.actualizado_en,
    ]
  );
}

export async function limpiarCacheDocumentos(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM cache_documentos_locales');
}

// --- 3. COLA DE CONSULTAS SIN CONEXIÓN (cola_consultas_offline) ---
export async function obtenerColaConsultas(
  modo?: ModoConsulta
): Promise<ConsultaOfflineItem[]> {
  const db = await getDb();
  if (modo) {
    return db.getAllAsync<ConsultaOfflineItem>(
      `SELECT * FROM cola_consultas_offline WHERE modo_consulta = ? ORDER BY id_local DESC`,
      [modo]
    );
  }
  return db.getAllAsync<ConsultaOfflineItem>(
    `SELECT * FROM cola_consultas_offline ORDER BY id_local DESC`
  );
}

export async function obtenerConsultasPendientes(): Promise<ConsultaOfflineItem[]> {
  const db = await getDb();
  return db.getAllAsync<ConsultaOfflineItem>(
    `SELECT * FROM cola_consultas_offline WHERE estado = 'PENDIENTE' ORDER BY id_local ASC`
  );
}

export async function reencolarConsultasError(): Promise<number> {
  const db = await getDb();
  const res = await db.runAsync(
    `UPDATE cola_consultas_offline
     SET estado = 'PENDIENTE'
     WHERE estado = 'ERROR'`
  );
  return res.changes ?? 0;
}

export async function limpiarColaConsultas(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM cola_consultas_offline');
}

export async function encolarConsultaOffline(params: {
  curso_id: string;
  asignatura_id: string;
  pregunta: string;
  modo_consulta: ModoConsulta;
  ayuda_offline_json?: string | null;
}): Promise<number> {
  const db = await getDb();
  const res = await db.runAsync(
    `INSERT INTO cola_consultas_offline
      (curso_id, asignatura_id, pregunta, modo_consulta, estado, respuesta_json, ayuda_offline_json, guardrail_status, creado_en)
     VALUES (?, ?, ?, ?, 'PENDIENTE', NULL, ?, NULL, ?)`,
    [
      params.curso_id,
      params.asignatura_id,
      params.pregunta,
      params.modo_consulta,
      params.ayuda_offline_json ?? null,
      new Date().toISOString(),
    ]
  );
  return Number(res.lastInsertRowId);
}

export async function marcarConsultaSincronizada(
  idLocal: number,
  respuesta: ConsultaRAGResponse
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE cola_consultas_offline
     SET estado = 'SINCRONIZADA', respuesta_json = ?, guardrail_status = ?
     WHERE id_local = ?`,
    [
      JSON.stringify(respuesta),
      respuesta?.guardrail_status ?? null,
      idLocal,
    ]
  );
}

export async function marcarConsultaError(idLocal: number): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE cola_consultas_offline SET estado = 'ERROR' WHERE id_local = ?`,
    [idLocal]
  );
}

// --- 4. CACHÉ DE ASIGNATURAS (cache_asignaturas_locales) ---
export async function obtenerAsignaturasLocales(): Promise<AsignaturaMovil[]> {
  const db = await getDb();
  return db.getAllAsync<AsignaturaMovil>(
    `SELECT asignatura_id, curso_id, nombre_asignatura, codigo_mineduc
     FROM cache_asignaturas_locales
     ORDER BY nombre_asignatura ASC`
  );
}

export async function reemplazarAsignaturasLocales(
  asignaturas: AsignaturaMovil[]
): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM cache_asignaturas_locales');
  for (const asig of asignaturas) {
    await db.runAsync(
      `INSERT OR REPLACE INTO cache_asignaturas_locales
        (asignatura_id, curso_id, nombre_asignatura, codigo_mineduc)
       VALUES (?, ?, ?, ?)`,
      [
        asig.asignatura_id,
        asig.curso_id,
        asig.nombre_asignatura,
        asig.codigo_mineduc,
      ]
    );
  }
}

export async function limpiarCacheAsignaturas(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM cache_asignaturas_locales');
}