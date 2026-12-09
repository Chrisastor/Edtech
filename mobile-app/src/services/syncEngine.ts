import * as FileSystem from 'expo-file-system';
import {
  marcarConsultaError,
  marcarConsultaSincronizada,
  obtenerConsultasPendientes,
  obtenerDocumentosLocales,
  upsertDocumentoLocal,
} from '../db/sqlite';
import { DocumentoRemoto, SyncResumen } from '../types/mobile';
import { API_URL, mobileApi, USE_MOCK } from './api';

async function guardarArchivoFisico(
  doc: DocumentoRemoto,
  token: string
): Promise<string> {
  const nombreSeguro = `${doc.documento_id}_${doc.nombre_archivo.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const contenidoOffline = `GUIA: ${doc.titulo_guia}\nOA: ${doc.objetivo_oa}\nSHA256: ${doc.hash_sha256}\n\n${doc.resumen_offline || ''}`;
  const urlDescarga = !USE_MOCK ? `${API_URL}/documentos/${doc.documento_id}/descargar` : undefined;
  const fsAny = FileSystem as any;

  try {
    // Soporte Expo SDK 54+ (Paths / File)
    if (fsAny.Paths?.document && fsAny.File) {
      const destino = new fsAny.File(fsAny.Paths.document, nombreSeguro);
      if (destino.exists) {
        destino.delete();
      }
      if (urlDescarga && fsAny.File.downloadFileAsync) {
        const res = await fsAny.File.downloadFileAsync(urlDescarga, destino, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return res?.uri || destino.uri;
      }
      destino.write(contenidoOffline);
      return destino.uri;
    }

    // Soporte Expo SDK 51-53 (documentDirectory)
    if (fsAny.documentDirectory) {
      const ruta = `${fsAny.documentDirectory}${nombreSeguro}`;
      if (urlDescarga && fsAny.downloadAsync) {
        const res = await fsAny.downloadAsync(urlDescarga, ruta, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return res.uri;
      }
      if (fsAny.writeAsStringAsync) {
        await fsAny.writeAsStringAsync(ruta, contenidoOffline);
        return ruta;
      }
    }
  } catch (err) {
    console.warn('No se pudo escribir en almacenamiento físico, usando caché lógica:', err);
  }

  return `sqlite-cache://${nombreSeguro}`;
}

export async function ejecutarSincronizacionCompleta(token: string): Promise<SyncResumen> {
  let descargados = 0;
  let omitidosPorHash = 0;
  let consultasSincronizadas = 0;
  let errores = 0;

  // 1. Sincronización diferencial de Guías PDF mediante hash_sha256
  const locales = await obtenerDocumentosLocales();
  const mapaHashLocal = new Map(locales.map((d) => [d.documento_id, d.hash_sha256]));
  const remotos = await mobileApi.listarDocumentosRemotos(token);

  for (const docRemoto of remotos) {
    const hashLocal = mapaHashLocal.get(docRemoto.documento_id);
    if (hashLocal && hashLocal === docRemoto.hash_sha256) {
      // El archivo no cambió: se omite descarga para ahorrar datos en red 3G (< 500 KB)
      omitidosPorHash += 1;
      continue;
    }

    try {
      const localUri = await guardarArchivoFisico(docRemoto, token);
      await upsertDocumentoLocal({
        ...docRemoto,
        local_uri: localUri,
        estado_sync: 'SINCRONIZADO',
        actualizado_en: new Date().toISOString(),
      });
      descargados += 1;
    } catch {
      errores += 1;
    }
  }

  // 2. Envío de cola_consultas_offline pendientes
  const pendientes = await obtenerConsultasPendientes();
  for (const item of pendientes) {
    try {
      const respuesta = await mobileApi.consultarTutorRAG(token, {
        curso_id: item.curso_id,
        asignatura_id: item.asignatura_id,
        pregunta: item.pregunta,
        modo_consulta: item.modo_consulta,
      });
      await marcarConsultaSincronizada(item.id_local, respuesta);
      consultasSincronizadas += 1;
    } catch {
      await marcarConsultaError(item.id_local);
      errores += 1;
    }
  }

  return {
    descargados,
    omitidosPorHash,
    consultasSincronizadas,
    errores,
    detalle: `Guías descargadas: ${descargados} | Omitidas por SHA-256 idéntico: ${omitidosPorHash} | Consultas offline sincronizadas: ${consultasSincronizadas}`,
  };
}