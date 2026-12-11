import * as FileSystem from 'expo-file-system';
import {
  marcarConsultaError,
  marcarConsultaSincronizada,
  obtenerConsultasPendientes,
  obtenerDocumentosLocales,
  reencolarConsultasError,
  upsertDocumentoLocal,
} from '../db/sqlite';
import { DocumentoLocal, DocumentoServidor, SyncResumen } from '../types/mobile';
import { mobileApi, obtenerUrlDescargaDocumento, USE_MOCK } from './api';

async function archivoFisicoExiste(localUri?: string | null): Promise<boolean> {
  if (!localUri || typeof localUri !== 'string') {
    return false;
  }

  if (localUri.startsWith('sqlite-cache://')) {
    return false;
  }

  const fsAny = FileSystem as any;

  try {
    if (fsAny.File) {
      const archivo = new fsAny.File(localUri);
      if (typeof archivo?.exists === 'boolean') {
        return archivo.exists;
      }
    }
  } catch {
    // Continuar con verificación por getInfoAsync si aplica
  }

  try {
    if (typeof fsAny.getInfoAsync === 'function') {
      const info = await fsAny.getInfoAsync(localUri);
      return Boolean(info?.exists);
    }
  } catch {
    return false;
  }

  return false;
}

async function guardarArchivoFisico(
  doc: DocumentoServidor,
  token: string
): Promise<{ uri: string; esRespaldoCache: boolean }> {
  const nombreLimpio = (doc.nombre_archivo || `${doc.documento_id}.pdf`).replace(
    /[^a-zA-Z0-9._-]/g,
    '_'
  );
  const nombreSeguro = `${doc.documento_id}_${nombreLimpio}`;
  const contenidoOffline =
    `GUIA: ${doc.titulo_guia}\n` +
    `OA: ${doc.objetivo_oa}\n` +
    `SHA256: ${doc.hash_sha256}\n\n` +
    `${doc.resumen_offline || ''}`;
  const urlDescarga = !USE_MOCK
    ? obtenerUrlDescargaDocumento(doc.documento_id)
    : undefined;
  const fsAny = FileSystem as any;

  // 1. Soporte Expo SDK 54+ (Paths / File)
  if (fsAny.Paths?.document && fsAny.File) {
    const destino = new fsAny.File(fsAny.Paths.document, nombreSeguro);
    try {
      if (destino.exists && typeof destino.delete === 'function') {
        destino.delete();
      }
    } catch {
      // Ignorar si no existía previamente
    }

    if (urlDescarga && typeof fsAny.File.downloadFileAsync === 'function') {
      const res = await fsAny.File.downloadFileAsync(urlDescarga, destino, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const statusCode = res?.statusCode ?? res?.status ?? 200;
      if (statusCode < 200 || statusCode >= 300) {
        throw new Error(`Descarga de guía falló (HTTP ${statusCode})`);
      }
      const uriFinal = res?.uri || destino.uri;
      if (!uriFinal || !(await archivoFisicoExiste(uriFinal))) {
        throw new Error('El archivo descargado no se encontró en el dispositivo.');
      }
      return { uri: uriFinal, esRespaldoCache: false };
    }

    if (!USE_MOCK) {
      throw new Error(
        'La API de descarga de archivos no está disponible en este dispositivo.'
      );
    }

    destino.write(contenidoOffline);
    return { uri: destino.uri, esRespaldoCache: true };
  }

  // 2. Soporte Expo SDK 51-53 (documentDirectory)
  if (fsAny.documentDirectory) {
    const ruta = `${fsAny.documentDirectory}${nombreSeguro}`;

    if (urlDescarga && typeof fsAny.downloadAsync === 'function') {
      const res = await fsAny.downloadAsync(urlDescarga, ruta, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const status = res?.status ?? 200;
      if (status < 200 || status >= 300) {
        throw new Error(`Descarga de guía falló (HTTP ${status})`);
      }
      const uriFinal = res?.uri || ruta;
      if (!(await archivoFisicoExiste(uriFinal))) {
        throw new Error('El archivo descargado no se guardó correctamente.');
      }
      return { uri: uriFinal, esRespaldoCache: false };
    }

    if (!USE_MOCK) {
      throw new Error('No se encontró método de descarga en expo-file-system.');
    }

    if (typeof fsAny.writeAsStringAsync === 'function') {
      await fsAny.writeAsStringAsync(ruta, contenidoOffline);
      return { uri: ruta, esRespaldoCache: true };
    }
  }

  if (!USE_MOCK) {
    throw new Error(
      'No hay directorio de almacenamiento disponible en el dispositivo.'
    );
  }

  return { uri: `sqlite-cache://${nombreSeguro}`, esRespaldoCache: true };
}

export async function ejecutarSincronizacionCompleta(
  token: string
): Promise<SyncResumen> {
  let guiasDescargadas = 0;
  let guiasOmitidasSinCambios = 0;
  let consultasEnviadas = 0;
  let consultasConError = 0;

  // 1. Sincronización diferencial de Guías PDF mediante hash_sha256 + existencia física
  const locales = await obtenerDocumentosLocales();
  const mapaLocalPorId = new Map<string, DocumentoLocal>(
    locales.map((d) => [d.documento_id, d])
  );
  const remotos = await mobileApi.listarDocumentosRemotos(token);

  for (const docRemoto of remotos) {
    const docLocal = mapaLocalPorId.get(docRemoto.documento_id);
    const hashCoincide = Boolean(
      docLocal?.hash_sha256 && docLocal.hash_sha256 === docRemoto.hash_sha256
    );
    const tieneArchivoValido = hashCoincide
      ? await archivoFisicoExiste(docLocal?.local_uri)
      : false;

    if (hashCoincide && tieneArchivoValido && docLocal?.local_uri) {
      await upsertDocumentoLocal({
        ...docLocal,
        ...docRemoto,
        local_uri: docLocal.local_uri,
        estado_sync: 'SINCRONIZADO',
        actualizado_en: docLocal.actualizado_en,
      });
      guiasOmitidasSinCambios += 1;
      continue;
    }

    try {
      const guardado = await guardarArchivoFisico(docRemoto, token);
      await upsertDocumentoLocal({
        ...docRemoto,
        local_uri: guardado.uri,
        estado_sync: 'SINCRONIZADO',
        actualizado_en: new Date().toISOString(),
      });
      guiasDescargadas += 1;
    } catch {
      consultasConError += 1;
    }
  }

  // 2. Reencolar consultas en 'ERROR' y enviar cola_consultas_offline pendientes
  await reencolarConsultasError();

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
      consultasEnviadas += 1;
    } catch {
      await marcarConsultaError(item.id_local);
      consultasConError += 1;
    }
  }

  return {
    guias_descargadas: guiasDescargadas,
    guias_omitidas_sin_cambios: guiasOmitidasSinCambios,
    consultas_enviadas: consultasEnviadas,
    consultas_con_error: consultasConError,
    timestamp: new Date().toISOString(),
  };
}