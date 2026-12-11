import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { mobileApi, USE_MOCK } from '../services/api';
import { TokenResponse } from '../types/mobile';

interface Props {
  initialEmail?: string;
  onLoginSuccess: (sesion: TokenResponse) => Promise<void>;
  onVolverHome?: () => void;
}

export default function LoginScreen({
  initialEmail,
  onLoginSuccess,
  onVolverHome,
}: Props) {
  const [email, setEmail] = useState(initialEmail || 'estudiante@colegio.cl');
  const [password, setPassword] = useState('password123');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialEmail) {
      setEmail(initialEmail);
    }
  }, [initialEmail]);

  const autenticar = async (correo: string, clave: string) => {
    setEmail(correo);
    setPassword(clave);
    setError(null);
    setCargando(true);
    try {
      const sesion = await mobileApi.login(correo, clave);
      await onLoginSuccess(sesion);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al iniciar sesión');
    } finally {
      setCargando(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollCenter}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
          <View style={styles.topActions}>
            {onVolverHome ? (
              <TouchableOpacity onPress={onVolverHome} style={styles.backBtn}>
                <Text style={styles.backBtnText}>← Volver al inicio</Text>
              </TouchableOpacity>
            ) : (
              <View />
            )}

            <Text style={styles.badge}>
              {USE_MOCK ? 'MODO MOCK' : 'FASTAPI REAL'} • OFFLINE-FIRST
            </Text>
          </View>

          <Text style={styles.title}>EdTech IA Móvil</Text>
          <Text style={styles.subtitle}>
            Acompañamiento Educativo 1° a 6° Básico (SQLite + Sync SHA-256)
          </Text>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <Text style={styles.label}>Correo electrónico</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="estudiante@colegio.cl"
          />

          <Text style={styles.label}>Contraseña</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="******"
          />

          <TouchableOpacity
            style={styles.primaryBtn}
            disabled={cargando}
            onPress={() => autenticar(email, password)}
          >
            {cargando ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryBtnText}>
                Iniciar Sesión (Guardar en SQLite)
              </Text>
            )}
          </TouchableOpacity>

          {USE_MOCK ? (
            <View style={styles.quickBox}>
              <Text style={styles.quickTitle}>ACCESOS RÁPIDOS DE PRUEBA QA</Text>
              <TouchableOpacity
                style={[
                  styles.quickBtn,
                  { backgroundColor: '#EEF2FF', borderColor: '#C7D2FE' },
                ]}
                onPress={() => autenticar('estudiante@colegio.cl', 'password123')}
              >
                <Text style={[styles.quickBtnText, { color: '#3730A3' }]}>
                  Entrar como ESTUDIANTE (Alias: Pudú Explorador)
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.quickBtn,
                  { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
                ]}
                onPress={() => autenticar('apoderado@colegio.cl', 'password123')}
              >
                <Text style={[styles.quickBtnText, { color: '#065F46' }]}>
                  Entrar como APODERADO (Modo Ayúdame a Ayudar)
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  scrollCenter: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 18,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  backBtn: {
    paddingVertical: 4,
  },
  backBtnText: {
    color: '#4F46E5',
    fontSize: 12,
    fontWeight: '700',
  },
  badge: {
    fontSize: 10,
    fontWeight: '800',
    color: '#4338CA',
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  title: {
    fontSize: 22,
    fontWeight: '900',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 12.5,
    color: '#64748B',
    marginTop: 4,
    marginBottom: 14,
  },
  errorBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  errorText: {
    color: '#991B1B',
    fontSize: 12,
    fontWeight: '600',
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
    marginTop: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
  primaryBtn: {
    backgroundColor: '#4F46E5',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 16,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  quickBox: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: 8,
  },
  quickTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.5,
  },
  quickBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  quickBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
});