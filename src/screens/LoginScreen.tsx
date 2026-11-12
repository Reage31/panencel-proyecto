import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../components/AppButton';
import { AppInput } from '../components/AppInput';
import { useAuth } from '../context/AuthContext';
import { resolveLoginEmail } from '../repositories/repositoryauth';
import { colors, spacing } from '../theme';

interface Props {
  onGoRegister: () => void;
}

export function LoginScreen({ onGoRegister }: Props) {
  const { authError, login, loginAsGuest } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async () => {
    const trimmed = identifier.trim();
    if (!trimmed || !password) {
      setError('Ingresa tu correo o usuario y contraseña.');
      return;
    }
    setSubmitting(true);
    try {
      let email = trimmed;
      if (!trimmed.includes('@')) {
        const resolved = await resolveLoginEmail(trimmed);
        if (!resolved) {
          setError('Credenciales inválidas.');
          return;
        }
        email = resolved;
      }
      const result = await login(email, password);
      if (!result.ok) setError(result.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo iniciar sesión.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'android' ? 'height' : 'padding'}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.logo}>🥖</Text>
        <Text style={styles.title}>PANENCEL</Text>
        <Text style={styles.subtitle}>Inicia sesión para hacer tu pedido</Text>

        <AppInput
          label="Correo o nombre de usuario"
          placeholder="correo@ejemplo.com o juan_perez"
          value={identifier}
          onChangeText={(t) => {
            setIdentifier(t);
            setError('');
          }}
        />
        <AppInput
          label="Contraseña"
          placeholder="••••••"
          secure
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            setError('');
          }}
        />

        {!!(error || authError) && (
          <Text style={styles.error}>{error || authError}</Text>
        )}

        <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
          <AppButton
            title={submitting ? 'Iniciando sesión…' : 'Iniciar sesión'}
            onPress={handleLogin}
            disabled={submitting}
          />
          <AppButton
            title="Crear cuenta"
            variant="outline"
            onPress={onGoRegister}
            disabled={submitting}
          />
          <AppButton title="Explorar como invitado" variant="link" onPress={loginAsGuest} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: 'center', padding: spacing.lg },
  logo: { fontSize: 64, textAlign: 'center' },
  title: {
    fontSize: 32,
    fontWeight: '800',
    color: colors.primary,
    textAlign: 'center',
    letterSpacing: 2,
  },
  subtitle: { color: colors.muted, textAlign: 'center', marginBottom: spacing.lg },
  error: { color: colors.danger, marginBottom: spacing.sm },
});
