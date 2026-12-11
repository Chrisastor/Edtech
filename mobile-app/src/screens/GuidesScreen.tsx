import React, { useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Sharing from 'expo-sharing';
import { simularCambioHashEnServidorMock, USE_MOCK } from '../services/api';
import { DocumentoLocal, SyncResumen } from '../types/mobile';

interface Props {
  documentos: DocumentoLocal[];
  isOnline: boolean;
  sincronizando: boolean;
  ultimoResumen: SyncResumen | null;
  onSyncNow: () => Promise<void>;
}

export default function GuidesScreen({
  documentos,
  isOnline,
  sincronizando,
  ultimoResumen,
  onSyncNow,
}: Props) {
  const [docSeleccionado, setDocSeleccionado] = useState<DocumentoLocal | null>(null);
  const [avisoHash, setAvisoHash] = useState<string | null>(null);
  const [versionMockActiva, setVersionMockActiva] = useState<1 | 2>(1);
  const [abriendoPdf, setAbriendoPdf] = useState(false);

  const handleSincronizar = async () => {
    if (!isOnline || sincronizando) return;
    setAvisoHash(null);
    await onSyncNow();
  };

  const handleSimularCambioHash = () => {
    simularCambioHashEnServidorMock();
    const siguienteVersion: 1 | 2 = versionMockActiva === 1 ? 2 : 1;
    setVersionMockActiva(siguienteVersion);
    setAvisoHash(
      siguienteVersion === 2
        ? 'Se actualizó el SHA-256 de Ciencias 4° (versión 2) en el servidor simulado. Presiona "Sincronizar Guías" para ver la descarga diferencial (1 descargada, 2 omitidas).'
        : 'Se restauró el SHA-256 original (versión 1) de Ciencias 4° en el servidor simulado. Presiona "Sincronizar Guías" para comprobar el cambio de hash.'
    );
  };

  const handleAbrirPdfLocal = async (doc: DocumentoLocal) => {
    if (!doc.local_uri || doc.local_uri.startsWith('sqlite-cache://')) {
      Alert.alert(
        'Archivo no descargado',
        'Esta guía solo tiene metadatos en caché. Conéctate a internet y presiona "Sincronizar Guías (SHA-256)" para descargar el archivo PDF.'
      );
      return;
    }

    try {
      setAbriendoPdf(true);
      const disponible = await Sharing.isAvailableAsync();
      if (!disponible) {
        Alert.alert(
          'Visor no disponible',
          `El archivo está guardado localmente en:\n${doc.local_uri}`
        );
        return;
      }

      await Sharing.shareAsync(doc.local_uri, {
        mimeType: 'application/pdf',
        dialogTitle: `Abrir o guardar ${doc.nombre_archivo}`,
        UTI: 'com.adobe.pdf',
      });
    } catch (err) {
      Alert.alert(
        'No se pudo abrir el PDF',
        err instanceof Error
          ? err.message
          : 'Vuelve a sincronizar la guía con conexión para descargar el archivo.'
      );
    } finally {
      setAbriendoPdf(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 32 }}>
      <View style={styles.syncCard}>
        <Text style={styles.sectionTitle}>Biblioteca de Guías Offline (SQLite)</Text>
        <Text style={styles.sectionSub}>
          Compara el hash SHA-256 local vs. servidor para descargar solo guías nuevas o modificadas.
        </Text>

        <View style={styles.btnRow}>
          <TouchableOpacity
            style={[
              styles.syncBtn,
              (!isOnline || sincronizando) && styles.btnDisabled,
            ]}
            disabled={!isOnline || sincronizando}
            onPress={handleSincronizar}
          >
            <Text style={styles.syncBtnText}>
              {sincronizando
                ? 'Sincronizando...'
                : isOnline
                ? 'Sincronizar Guías (SHA-256)'
                : 'Sin red (Lectura Offline Activa)'}
            </Text>
          </TouchableOpacity>
        </View>

        {USE_MOCK ? (
          <TouchableOpacity style={styles.mockBtn} onPress={handleSimularCambioHash}>
            <Text style={styles.mockBtnText}>
              Simular actualización de 1 guía en servidor (Prueba QA SHA-256)
            </Text>
          </TouchableOpacity>
        ) : null}

        {avisoHash ? (
          <View style={styles.infoBox}>
            <Text style={styles.infoText}>{avisoHash}</Text>
          </View>
        ) : null}

        {ultimoResumen ? (
          <View style={styles.summaryBox}>
            <Text style={styles.summaryTitle}>Resultado última sincronización:</Text>
            <Text style={styles.summaryText}>
              Guías descargadas: {ultimoResumen.guias_descargadas} | Omitidas por SHA-256 idéntico:{' '}
              {ultimoResumen.guias_omitidas_sin_cambios} | Consultas enviadas:{' '}
              {ultimoResumen.consultas_enviadas}
              {ultimoResumen.consultas_con_error > 0
                ? ` | Errores: ${ultimoResumen.consultas_con_error}`
                : ''}
            </Text>
          </View>
        ) : null}
      </View>

      <Text style={styles.listHeader}>
        Guías guardadas en el dispositivo ({documentos.length})
      </Text>

      {documentos.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            Aún no hay guías en SQLite. Presiona "Sincronizar Guías" con conexión para descargarlas y poder leerlas sin señal.
          </Text>
        </View>
      ) : (
        documentos.map((doc) => (
          <TouchableOpacity
            key={doc.documento_id}
            style={styles.docCard}
            onPress={() => setDocSeleccionado(doc)}
          >
            <View style={styles.docHeader}>
              <Text style={styles.oaBadge}>{doc.objetivo_oa}</Text>
              <Text style={styles.syncBadge}>{doc.estado_sync || 'OFFLINE OK'}</Text>
            </View>
            <Text style={styles.docTitle}>{doc.titulo_guia}</Text>
            <Text style={styles.docMeta}>
              Archivo: {doc.nombre_archivo} • {((doc.peso_bytes || 0) / 1024).toFixed(1)} KB
            </Text>
            <Text style={styles.hashText} numberOfLines={1}>
              SHA-256: {doc.hash_sha256}
            </Text>
            <Text style={styles.tapHint}>Tocar para abrir guía y PDF sin conexión →</Text>
          </TouchableOpacity>
        ))
      )}

      <Modal
        visible={Boolean(docSeleccionado)}
        animationType="slide"
        transparent
        onRequestClose={() => setDocSeleccionado(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.oaBadge}>{docSeleccionado?.objetivo_oa}</Text>
            <Text style={styles.modalTitle}>{docSeleccionado?.titulo_guia}</Text>
            <Text style={styles.modalMeta}>
              Archivo: {docSeleccionado?.nombre_archivo} • {docSeleccionado?.estado_sync}
            </Text>
            <Text style={styles.modalMeta} numberOfLines={2}>
              Ruta local: {docSeleccionado?.local_uri}
            </Text>

            <ScrollView style={styles.modalBody}>
              <Text style={styles.modalContent}>
                {docSeleccionado?.resumen_offline?.trim()
                  ? docSeleccionado.resumen_offline
                  : 'Guía PDF almacenada localmente en el dispositivo y lista para lectura sin conexión.'}
              </Text>
            </ScrollView>

            {docSeleccionado ? (
              <TouchableOpacity
                style={[styles.pdfBtn, abriendoPdf && styles.btnDisabled]}
                disabled={abriendoPdf}
                onPress={() => handleAbrirPdfLocal(docSeleccionado)}
              >
                <Text style={styles.pdfBtnText}>
                  {abriendoPdf ? 'Abriendo PDF...' : 'Abrir / Guardar PDF descargado'}
                </Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => setDocSeleccionado(null)}
            >
              <Text style={styles.closeBtnText}>Cerrar Guía</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14, backgroundColor: '#F1F5F9' },
  syncCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 15,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 16,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  sectionSub: { fontSize: 12, color: '#64748B', marginTop: 3, marginBottom: 12 },
  btnRow: { flexDirection: 'row', gap: 8 },
  syncBtn: {
    flex: 1,
    backgroundColor: '#4F46E5',
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnDisabled: { backgroundColor: '#94A3B8' },
  syncBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  mockBtn: {
    marginTop: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  mockBtnText: { color: '#92400E', fontSize: 11, fontWeight: '700', textAlign: 'center' },
  infoBox: {
    marginTop: 8,
    padding: 9,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  infoText: { fontSize: 11, color: '#1E40AF' },
  summaryBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  summaryTitle: { fontSize: 11, fontWeight: '800', color: '#065F46' },
  summaryText: { fontSize: 12, color: '#065F46', marginTop: 2 },
  listHeader: {
    fontSize: 12,
    fontWeight: '800',
    color: '#475569',
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    padding: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyText: { fontSize: 13, color: '#64748B', textAlign: 'center' },
  docCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 10,
  },
  docHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    gap: 8,
  },
  oaBadge: {
    backgroundColor: '#EEF2FF',
    color: '#3730A3',
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  syncBadge: {
    backgroundColor: '#DCFCE7',
    color: '#166534',
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  docTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  docMeta: { fontSize: 11, color: '#64748B', marginTop: 4 },
  hashText: { fontSize: 10, color: '#94A3B8', marginTop: 4, fontFamily: 'monospace' },
  tapHint: { fontSize: 11, color: '#4F46E5', fontWeight: '700', marginTop: 8 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    maxHeight: '82%',
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A', marginTop: 8 },
  modalMeta: { fontSize: 10, color: '#64748B', marginTop: 2, marginBottom: 6 },
  modalBody: {
    backgroundColor: '#F8FAFC',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: 6,
    marginBottom: 12,
  },
  modalContent: { fontSize: 14, color: '#1E293B', lineHeight: 21 },
  pdfBtn: {
    backgroundColor: '#4F46E5',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 8,
  },
  pdfBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  closeBtn: {
    backgroundColor: '#0F172A',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  closeBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
});