import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppButton } from '../components/AppButton';
import { AppInput } from '../components/AppInput';
import { useAuth } from '../context/AuthContext';
import { checkUsernameAvailable } from '../repositories/repositoryauth';
import { colors, spacing } from '../theme';

interface Props {
  onGoLogin: () => void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,30}$/;

export function RegisterScreen({ onGoLogin }: Props) {
  const { register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleRegister = async () => {
    if (!name.trim()) return setError('Ingresa tu nombre.');
    if (!EMAIL_REGEX.test(email.trim())) return setError('Ingresa un correo válido.');

    const trimmedUsername = username.trim();
    if (!USERNAME_REGEX.test(trimmedUsername)) {
      return setError(
        'El nombre de usuario debe tener entre 3 y 30 caracteres alfanuméricos o guiones bajos.',
      );
    }

    if (password.length < 6) {
      return setError('La contraseña debe tener al menos 6 caracteres.');
    }
    if (password !== confirm) {
      return setError('Las contraseñas no coinciden.');
    }

    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      let available = true;
      try {
        available = await checkUsernameAvailable(trimmedUsername);
      } catch {
        return setError(
          'No se pudo verificar el nombre de usuario. Inténtalo de nuevo.',
        );
      }
      if (!available) {
        return setError('Ese nombre de usuario ya está en uso.');
      }

      const result = await register(name, email, password, trimmedUsername);
      if (!result.ok) setError(result.message);
      else setMessage(result.message ?? 'Cuenta creada.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo crear la cuenta.');
    } finally {
      setSubmitting(false);
    }
  };

  const onChange = (setter: (v: string) => void) => (v: string) => {
    setter(v);
    setError('');
    setMessage('');
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'android' ? 'height' : 'padding'}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Crear cuenta</Text>
        <Text style={styles.subtitle}>Regístrate para guardar tus pedidos</Text>

        <AppInput
          label="Nombre completo"
          placeholder="Tu nombre"
          autoCapitalize="words"
          value={name}
          onChangeText={onChange(setName)}
        />
        <AppInput
          label="Correo electrónico"
          placeholder="correo@ejemplo.com"
          keyboardType="email-address"
          value={email}
          onChangeText={onChange(setEmail)}
        />
        <AppInput
          label="Nombre de usuario"
          placeholder="ej. juan_perez"
          value={username}
          onChangeText={onChange(setUsername)}
        />
        <Text style={styles.helper}>
          3 a 30 caracteres alfanuméricos o guiones bajos. Podrás iniciar sesión
          con tu correo o con este nombre.
        </Text>
        <AppInput
          label="Contraseña"
          placeholder="Mínimo 6 caracteres"
          secure
          value={password}
          onChangeText={onChange(setPassword)}
        />
        <AppInput
          label="Confirmar contraseña"
          placeholder="Repite tu contraseña"
          secure
          value={confirm}
          onChangeText={onChange(setConfirm)}
        />

        {!!error && <Text style={styles.error}>{error}</Text>}
        {!!message && <Text style={styles.success}>{message}</Text>}

        <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
          <AppButton
            title={submitting ? 'Creando cuenta…' : 'Registrarme'}
            onPress={handleRegister}
            disabled={submitting}
          />
          <AppButton
            title="Ya tengo cuenta"
            variant="link"
            onPress={onGoLogin}
            disabled={submitting}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: 'center', padding: spacing.lg },
  title: { fontSize: 28, fontWeight: '800', color: colors.primary, textAlign: 'center' },
  subtitle: { color: colors.muted, textAlign: 'center', marginBottom: spacing.lg },
  error: { color: colors.danger, marginBottom: spacing.sm },
  success: { color: '#1B5E20', marginBottom: spacing.sm },
  helper: {
    color: colors.muted,
    fontSize: 12,
    marginTop: -spacing.xs,
    marginBottom: spacing.sm,
  },
});
