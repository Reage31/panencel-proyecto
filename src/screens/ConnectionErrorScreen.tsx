import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../components/AppButton';
import { colors, spacing } from '../theme';

interface Props {
  message: string;
  retrying: boolean;
  onRetry: () => void;
  onLogout: () => void;
}

/**
 * Se muestra cuando hay una sesión guardada pero no se pudo cargar el
 * perfil por falta de internet. Evita mandar al usuario al login sin razón:
 * solo tiene que reintentar cuando vuelva la señal.
 */
export function ConnectionErrorScreen({ message, retrying, onRetry, onLogout }: Props) {
  return (
    <View style={styles.container}>
      <Text style={styles.icon}>📡</Text>
      <Text style={styles.title}>Sin conexión</Text>
      <Text style={styles.message}>{message}</Text>
      <View style={styles.actions}>
        <AppButton
          title={retrying ? 'Reintentando…' : 'Reintentar'}
          onPress={onRetry}
          disabled={retrying}
        />
        <AppButton title="Cerrar sesión" variant="link" onPress={onLogout} disabled={retrying} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
  icon: { fontSize: 56, textAlign: 'center' },
  title: { fontSize: 26, fontWeight: '800', color: colors.text, textAlign: 'center' },
  message: { color: colors.muted, textAlign: 'center', lineHeight: 21 },
  actions: { gap: spacing.sm, marginTop: spacing.md },
});
