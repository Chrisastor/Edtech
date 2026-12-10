import React, { useState } from 'react';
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
  onLoginSuccess: (sesion: TokenResponse) => Promise<void>;
}

export default function LoginScreen({ onLoginSuccess }: Props) {
  const [email, setEmail] = useState('estudiante@colegio.cl');
  const [password, setPassword] = useState('password123');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const autenticar = async (correo: string, clave: string) => {
    if (cargando) return;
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

  const usarAccesoRapido = async (correoDemo: string, claveDemo: string) => {
    setEmail(correoDemo);
    setPassword(claveDemo);
    await autenticar(correoDemo, claveDemo);
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
          <Text style={styles.badge}>
            {USE_MOCK ? 'MODO SIMULADO (MOCK)' : 'FASTAPI REAL'} • OFFLINE-FIRST
          </Text>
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
            autoCorrect={false}
            keyboardType="email-address"
            placeholder="estudiante@colegio.cl"
            editable={!cargando}
          />

          <Text style={styles.label}>Contraseña</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="******"
            editable={!cargando}
          />

          <TouchableOpacity
            style={[styles.primaryBtn, cargando && styles.btnDisabled]}
            disabled={cargando}
            onPress={() => autenticar(email, password)}
          >
            {cargando ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryBtnText}>Iniciar Sesión (Guardar en SQLite)</Text>
            )}
          </TouchableOpacity>

          {USE_MOCK ? (
            <View style={styles.quickBox}>
              <Text style={styles.quickTitle}>ACCESOS RÁPIDOS DE PRUEBA QA</Text>
              <TouchableOpacity
                style={[
                  styles.quickBtn,
                  { backgroundColor: '#EEF2FF', borderColor: '#C7D2FE' },
                  cargando && styles.btnDisabled,
                ]}
                disabled={cargando}
                onPress={() => usarAccesoRapido('estudiante@colegio.cl', 'password123')}
              >
                <Text style={[styles.quickBtnText, { color: '#3730A3' }]}>
                  Entrar como ESTUDIANTE (Alias: Pudú Explorador)
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.quickBtn,
                  { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
                  cargando && styles.btnDisabled,
                ]}
                disabled={cargando}
                onPress={() => usarAccesoRapido('apoderado@colegio.cl', 'password123')}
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
  flex: {
    flex: 1,
    backgroundColor: '#F1F5F9',
  },
  container: {
    flexGrow: 1,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 22,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEF3C7',
    color: '#92400E',
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    marginBottom: 10,
  },
  title: { fontSize: 22, fontWeight: '800', color: '#0F172A' },
  subtitle: { fontSize: 12, color: '#64748B', marginTop: 4, marginBottom: 18 },
  label: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 5 },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 14,
    backgroundColor: '#FFFFFF',
  },
  primaryBtn: {
    backgroundColor: '#4F46E5',
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnDisabled: { opacity: 0.6 },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  errorBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 10,
    borderRadius: 10,
    marginBottom: 12,
  },
  errorText: { color: '#B91C1C', fontSize: 12 },
  quickBox: {
    marginTop: 18,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: 8,
  },
  quickTitle: { fontSize: 11, fontWeight: '700', color: '#64748B', marginBottom: 4 },
  quickBtn: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  quickBtnText: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
});