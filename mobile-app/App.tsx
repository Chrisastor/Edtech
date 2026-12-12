import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import NetInfo from '@react-native-community/netinfo';
import {
  borrarSesionLocal,
  guardarSesionLocal,
  initDatabase,
  limpiarCacheAsignaturas,
  obtenerAsignaturasLocales,
  obtenerColaConsultas,
  obtenerDocumentosLocales,
  obtenerSesionLocal,
} from './src/db/sqlite';
import { ejecutarSincronizacionCompleta } from './src/services/syncEngine';
import HomeScreen from './src/screens/HomeScreen';
import LoginScreen from './src/screens/LoginScreen';
import GuidesScreen from './src/screens/GuidesScreen';
import TutorScreen from './src/screens/TutorScreen';
import {
  AsignaturaMovil,
  ConsultaOfflineItem,
  DocumentoLocal,
  SyncResumen,
  TokenResponse,
} from './src/types/mobile';

function MainApp() {
  const insets = useSafeAreaInsets();
  const [listo, setListo] = useState(false);
  const [sesion, setSesion] = useState<TokenResponse | null>(null);
  const [mostrarLogin, setMostrarLogin] = useState(false);
  const [correoInicialLogin, setCorreoInicialLogin] = useState<string | undefined>(
    undefined
  );
  const [tab, setTab] = useState<'guias' | 'tutor'>('guias');
  const [redRealOnline, setRedRealOnline] = useState(true);
  const [forzarOfflineQA, setForzarOfflineQA] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);

  const [documentos, setDocumentos] = useState<DocumentoLocal[]>([]);
  const [asignaturas, setAsignaturas] = useState<AsignaturaMovil[]>([]);
  const [consultas, setConsultas] = useState<ConsultaOfflineItem[]>([]);
  const [ultimoResumen, setUltimoResumen] = useState<SyncResumen | null>(null);

  const syncLockRef = useRef(false);

  const isOnline = redRealOnline && !forzarOfflineQA;
  const pendientesCount = consultas.filter(
    (c) => c.estado === 'PENDIENTE' || c.estado === 'ERROR'
  ).length;

  const recargarDesdeSQLite = useCallback(async (sesionActiva: TokenResponse | null) => {
    const [docs, asigs] = await Promise.all([
      obtenerDocumentosLocales(),
      obtenerAsignaturasLocales().catch(() => [] as AsignaturaMovil[]),
    ]);
    setDocumentos(docs);
    setAsignaturas(asigs);

    if (sesionActiva) {
      const modo = sesionActiva.rol_activo === 'APODERADO' ? 'PADRE' : 'ALUMNO';
      const cola = await obtenerColaConsultas(modo);
      setConsultas(cola);
    } else {
      setConsultas([]);
    }
  }, []);

  useEffect(() => {
    let montado = true;
    (async () => {
      await initDatabase();
      const sesionGuardada = await obtenerSesionLocal();
      if (!montado) return;
      setSesion(sesionGuardada);
      await recargarDesdeSQLite(sesionGuardada);
      setListo(true);
    })();

    const unsub = NetInfo.addEventListener((state) => {
      const conectado = Boolean(
        state.isConnected && state.isInternetReachable !== false
      );
      setRedRealOnline(conectado);
    });
    return () => {
      montado = false;
      unsub();
    };
  }, [recargarDesdeSQLite]);

  const sincronizarAhora = useCallback(async () => {
    if (!sesion || !isOnline || syncLockRef.current) return;
    syncLockRef.current = true;
    setSincronizando(true);
    try {
      const resumen = await ejecutarSincronizacionCompleta(sesion.access_token);
      setUltimoResumen(resumen);
      await recargarDesdeSQLite(sesion);
    } finally {
      syncLockRef.current = false;
      setSincronizando(false);
    }
  }, [sesion, isOnline, recargarDesdeSQLite]);

  // Sincronización automática al recuperar señal con consultas pendientes
  useEffect(() => {
    if (isOnline && sesion && pendientesCount > 0 && !syncLockRef.current) {
      void sincronizarAhora();
    }
  }, [isOnline, sesion, pendientesCount, sincronizarAhora]);

  const handleLoginSuccess = async (nuevaSesion: TokenResponse) => {
    setConsultas([]);
    setAsignaturas([]);
    setUltimoResumen(null);
    setTab('guias');
    setMostrarLogin(false);
    await limpiarCacheAsignaturas();
    await guardarSesionLocal(nuevaSesion);
    setSesion(nuevaSesion);
    await recargarDesdeSQLite(nuevaSesion);
  };

  const ejecutarCierreSesion = async () => {
    await borrarSesionLocal();
    await limpiarCacheAsignaturas();
    setSesion(null);
    setAsignaturas([]);
    setConsultas([]);
    setUltimoResumen(null);
    setTab('guias');
    setMostrarLogin(false);
  };

  const handleLogout = () => {
    const mensajeConfirmacion =
      pendientesCount > 0
        ? `Tienes ${pendientesCount} consulta(s) pendiente(s) en la cola offline. Si sales ahora, se enviarán cuando vuelvas a iniciar sesión con internet.\n\n¿Deseas cerrar sesión de todos modos?`
        : '¿Deseas cerrar tu sesión en este dispositivo? Las guías descargadas en SQLite seguirán disponibles.';

    Alert.alert('Cerrar sesión', mensajeConfirmacion, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Cerrar sesión',
        style: 'destructive',
        onPress: () => {
          void ejecutarCierreSesion();
        },
      },
    ]);
  };

  if (!listo) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color="#4F46E5" />
        <Text style={styles.loadingText}>Inicializando SQLite Offline-First...</Text>
      </View>
    );
  }

  if (!sesion) {
    if (!mostrarLogin) {
      return (
        <HomeScreen
          isOnline={isOnline}
          documentosEnCache={documentos.length}
          onIrALogin={(correoSugerido) => {
            setCorreoInicialLogin(correoSugerido);
            setMostrarLogin(true);
          }}
        />
      );
    }

    return (
      <LoginScreen
        initialEmail={correoInicialLogin}
        onLoginSuccess={handleLoginSuccess}
        onVolverHome={() => setMostrarLogin(false)}
      />
    );
  }

  // Protección de identidad infantil: mostrar siempre alias_infantil para ESTUDIANTE
  const nombreEnPantalla =
    sesion.rol_activo === 'ESTUDIANTE'
      ? sesion.alias_infantil || 'Estudiante'
      : sesion.nombre_visible;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {/* Cabecera */}
      <View style={styles.header}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={styles.headerName}>{nombreEnPantalla}</Text>
          <Text style={styles.headerRole}>
            Rol: {sesion.rol_activo} • Pendientes en cola: {pendientesCount}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.logoutBtn}
          onPress={handleLogout}
          activeOpacity={0.8}
        >
          <Text style={styles.logoutText}>Cerrar sesión</Text>
        </TouchableOpacity>
      </View>

      {/* Banner de conectividad + interruptor QA Offline */}
      <View
        style={[
          styles.netBar,
          { backgroundColor: isOnline ? '#DCFCE7' : '#FEF3C7' },
        ]}
      >
        <Text
          style={[
            styles.netText,
            { color: isOnline ? '#166534' : '#92400E' },
          ]}
        >
          {isOnline
            ? '● EN LÍNEA (Sync disponible)'
            : '● SIN CONEXIÓN (Operando en SQLite)'}
        </Text>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Simular Offline</Text>
          <Switch value={forzarOfflineQA} onValueChange={setForzarOfflineQA} />
        </View>
      </View>

      {/* Aviso si inicia sesión un DOCENTE_UTP */}
      {sesion.rol_activo === 'DOCENTE_UTP' ? (
        <View style={styles.docenteNotice}>
          <Text style={styles.docenteNoticeText}>
            Estás en modo vista previa docente. La gestión de cursos y subida de PDFs se realiza exclusivamente en el Portal Web Docente.
          </Text>
        </View>
      ) : null}

      {/* Pantalla activa */}
      <View style={{ flex: 1 }}>
        {tab === 'guias' ? (
          <GuidesScreen
            documentos={documentos}
            asignaturas={asignaturas}
            isOnline={isOnline}
            sincronizando={sincronizando}
            ultimoResumen={ultimoResumen}
            onSyncNow={sincronizarAhora}
          />
        ) : (
          <TutorScreen
            sesion={sesion}
            isOnline={isOnline}
            consultas={consultas}
            onRefreshQueue={() => recargarDesdeSQLite(sesion)}
          />
        )}
      </View>

      {/* Barra inferior de pestañas respetando el área segura de Android/iOS */}
      <View style={[styles.tabBar, { paddingBottom: insets.bottom + 8 }]}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'guias' && styles.tabBtnActive]}
          onPress={() => setTab('guias')}
        >
          <Text style={[styles.tabText, tab === 'guias' && styles.tabTextActive]}>
            Guías Offline ({documentos.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'tutor' && styles.tabBtnActive]}
          onPress={() => setTab('tutor')}
        >
          <Text style={[styles.tabText, tab === 'tutor' && styles.tabTextActive]}>
            {sesion.rol_activo === 'APODERADO'
              ? 'Ayúdame a Ayudar'
              : 'Tutor IA Socrático'}
            {pendientesCount > 0 ? ` (${pendientesCount})` : ''}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
  },
  loadingText: { marginTop: 10, color: '#475569', fontSize: 13 },
  header: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerName: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  headerRole: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
  logoutBtn: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  logoutText: { color: '#F8FAFC', fontSize: 12, fontWeight: '700' },
  netBar: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  netText: { fontSize: 11, fontWeight: '800' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  switchLabel: { fontSize: 11, fontWeight: '700', color: '#334155' },
  docenteNotice: {
    backgroundColor: '#EFF6FF',
    padding: 10,
    borderBottomWidth: 1,
    borderColor: '#BFDBFE',
  },
  docenteNoticeText: { fontSize: 11, color: '#1E40AF' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#CBD5E1',
  },
  tabBtn: { flex: 1, paddingVertical: 13, alignItems: 'center' },
  tabBtnActive: { borderTopWidth: 3, borderTopColor: '#4F46E5' },
  tabText: { fontSize: 13, fontWeight: '700', color: '#64748B' },
  tabTextActive: { color: '#4F46E5' },
});