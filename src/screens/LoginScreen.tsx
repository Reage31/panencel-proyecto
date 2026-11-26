import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../components/AppButton';
import { AppInput } from '../components/AppInput';
import { useAuth } from '../context/AuthContext';
import { resolveLoginEmail } from '../repositories/repositoryauth';
import { colors, spacing } from '../theme';
import { classifyError } from '../supabase/servererrors';
import { validateEmail } from '../supabase/localerrors';

/**
 * Revisa el campo "correo o usuario" del login. Si tiene @ se valida como
 * correo; si no, como nombre de usuario (sin espacios ni símbolos).
 */
function validateIdentifier(value: string): string {
  const text = value.trim();
  if (!text) return 'Escribe tu correo o tu nombre de usuario.';
  if (text.includes('@')) return validateEmail(text);
  if (/\s/.test(text)) return 'El nombre de usuario no lleva espacios.';
  if (!/^[a-zA-Z0-9_]{3,30}$/.test(text)) {
    return 'El nombre de usuario solo tiene letras, números o guion bajo (3 a 30).';
  }
  return '';
}

interface Props {
  onGoRegister: () => void;
}

export function LoginScreen({ onGoRegister }: Props) {
  const { authError, login, loginAsGuest } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ identifier?: string; password?: string }>({});
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async () => {
    const trimmed = identifier.trim();
    const nextErrors = {
      identifier: validateIdentifier(trimmed),
      password: password ? '' : 'Escribe tu contraseña.',
    };
    setFieldErrors(nextErrors);
    if (nextErrors.identifier || nextErrors.password) return;
    setSubmitting(true);
    try {
      let email = trimmed;
      if (!trimmed.includes('@')) {
        const resolved = await resolveLoginEmail(trimmed);
        if (!resolved) {
          setError('Usuario o contraseña incorrectos.');
          return;
        }
        email = resolved;
      }
      const result = await login(email, password);
      if (!result.ok) setError(result.message);
    } catch (cause) {
      setError(classifyError(cause).message);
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
          autoCorrect={false}
          keyboardType="email-address"
          error={fieldErrors.identifier}
          onChangeText={(t) => {
            setIdentifier(t);
            setError('');
            setFieldErrors((prev) => ({ ...prev, identifier: '' }));
          }}
        />
        <AppInput
          label="Contraseña"
          placeholder="••••••"
          secure
          value={password}
          error={fieldErrors.password}
          onChangeText={(t) => {
            setPassword(t);
            setError('');
            setFieldErrors((prev) => ({ ...prev, password: '' }));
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
