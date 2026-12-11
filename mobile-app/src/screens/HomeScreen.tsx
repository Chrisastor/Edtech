import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { USE_MOCK } from '../services/api';

interface Props {
  isOnline: boolean;
  documentosEnCache: number;
  onIrALogin: (correoSugerido?: string) => void;
}

export default function HomeScreen({
  isOnline,
  documentosEnCache,
  onIrALogin,
}: Props) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 20, 28) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Cabecera de estado */}
        <View style={styles.topRow}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>
              {USE_MOCK ? 'MODO DEMO (MOCK)' : 'FASTAPI REAL'} • OFFLINE-FIRST
            </Text>
          </View>

          <View
            style={[
              styles.netPill,
              { backgroundColor: isOnline ? '#064E3B' : '#78350F' },
            ]}
          >
            <Text
              style={[
                styles.netPillText,
                { color: isOnline ? '#6EE7B7' : '#FDE68A' },
              ]}
            >
              {isOnline ? '● En línea' : '● Sin red'}
            </Text>
          </View>
        </View>

        {/* Hero principal */}
        <View style={styles.hero}>
          <Text style={styles.kicker}>CURRÍCULUM 1° A 6° BÁSICO · CHILE</Text>
          <Text style={styles.title}>EdTech IA Móvil</Text>
          <Text style={styles.subtitle}>
            Tu respaldo de estudio con SQLite e Inteligencia Artificial. Descarga las
            guías de tu profesor y resuelve dudas con pistas socráticas incluso sin
            conexión a internet.
          </Text>
        </View>

        {/* Tarjetas de características */}
        <View style={styles.cardsStack}>
          <View style={styles.featureCard}>
            <Text style={styles.featureTitle}>
              Guías PDF Offline ({documentosEnCache} en dispositivo)
            </Text>
            <Text style={styles.featureBody}>
              Sincronización diferencial mediante SHA-256 para descargar solo guías
              nuevas o actualizadas sin gastar datos móviles.
            </Text>
          </View>

          <View style={styles.featureCard}>
            <Text style={styles.featureTitle}>
              Tutor Socrático & "Ayúdame a Ayudar"
            </Text>
            <Text style={styles.featureBody}>
              Pistas paso a paso para estudiantes (protegidos con alias infantil) y
              pautas didácticas de 3 pasos para apoderados.
            </Text>
          </View>

          <View style={styles.featureCard}>
            <Text style={styles.featureTitle}>Cola Automática Sin Señal</Text>
            <Text style={styles.featureBody}>
              Si pierdes conexión, tus preguntas se guardan en SQLite y se envían
              solas apenas recuperas señal Wi-Fi o datos.
            </Text>
          </View>
        </View>

        {/* Botones de acción */}
        <View style={styles.actionsBox}>
          <TouchableOpacity
            style={styles.primaryBtn}
            activeOpacity={0.85}
            onPress={() => onIrALogin()}
          >
            <Text style={styles.primaryBtnText}>Ingresar a mi Cuenta</Text>
          </TouchableOpacity>

          <View style={styles.profilesRow}>
            <TouchableOpacity
              style={styles.secondaryBtn}
              activeOpacity={0.85}
              onPress={() => onIrALogin('estudiante@colegio.cl')}
            >
              <Text style={styles.secondaryBtnText}>Soy Estudiante</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryBtn}
              activeOpacity={0.85}
              onPress={() => onIrALogin('apoderado@colegio.cl')}
            >
              <Text style={styles.secondaryBtnText}>Soy Apoderado</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.footerNote}>
            ¿Aún no tienes cuenta familiar? Regístrate en el Portal Web con tu código
            de vinculación de 4 dígitos y entra aquí con tu correo.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badge: {
    backgroundColor: 'rgba(79, 70, 229, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.4)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  badgeText: {
    color: '#C7D2FE',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  netPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  netPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  hero: {
    marginTop: 22,
    marginBottom: 20,
  },
  kicker: {
    color: '#818CF8',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  subtitle: {
    color: '#CBD5E1',
    fontSize: 14,
    lineHeight: 21,
    marginTop: 10,
  },
  cardsStack: {
    gap: 12,
  },
  featureCard: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 16,
    padding: 15,
  },
  featureTitle: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 4,
  },
  featureBody: {
    color: '#94A3B8',
    fontSize: 12.5,
    lineHeight: 18,
  },
  actionsBox: {
    marginTop: 24,
    gap: 10,
  },
  primaryBtn: {
    backgroundColor: '#4F46E5',
    paddingVertical: 15,
    borderRadius: 14,
    alignItems: 'center',
    shadowColor: '#4F46E5',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 4,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  profilesRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#475569',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '700',
  },
  footerNote: {
    color: '#64748B',
    fontSize: 11.5,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 6,
  },
});