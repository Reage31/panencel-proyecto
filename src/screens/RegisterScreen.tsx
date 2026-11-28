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
import { classifyError } from '../supabase/servererrors';
import {
  FieldErrors,
  LIMITS,
  isValid,
  validateEmail,
  validateNewPassword,
  validatePasswordConfirm,
  validatePersonName,
  validateUsername,
} from '../supabase/localerrors';

interface Props {
  onGoLogin: () => void;
  /** Mensaje opcional arriba del formulario (por ejemplo, al venir de modo invitado). */
  notice?: string | null;
}

type RegisterField = 'name' | 'email' | 'username' | 'password' | 'confirm';

export function RegisterScreen({ onGoLogin, notice = null }: Props) {
  const { register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<RegisterField>>({});
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleRegister = async () => {
    // Revisa todos los campos a la vez y marca cada uno que esté mal.
    const trimmedUsername = username.trim();
    const nextErrors: FieldErrors<RegisterField> = {
      name: validatePersonName(name),
      email: validateEmail(email),
      username: validateUsername(trimmedUsername, true),
      password: validateNewPassword(password),
      confirm: validatePasswordConfirm(password, confirm),
    };
    setFieldErrors(nextErrors);
    if (!isValid(nextErrors)) {
      setError('Revisa los campos marcados en rojo.');
      return;
    }

    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      let available = true;
      try {
        available = await checkUsernameAvailable(trimmedUsername);
      } catch (cause) {
        return setError(
          `No se pudo verificar el nombre de usuario. ${classifyError(cause).message}`,
        );
      }
      if (!available) {
        setFieldErrors((prev) => ({ ...prev, username: 'Ese nombre de usuario ya está en uso. Prueba con otro.' }));
        return;
      }

      const result = await register(name, email, password, trimmedUsername);
      if (!result.ok) setError(result.message);
      else setMessage(result.message ?? 'Cuenta creada.');
    } catch (cause) {
      setError(classifyError(cause).message);
    } finally {
      setSubmitting(false);
    }
  };

  // Al escribir se borra el error de ese campo y el mensaje general.
  const onChange = (field: RegisterField, setter: (v: string) => void) => (v: string) => {
    setter(v);
    setError('');
    setMessage('');
    if (fieldErrors[field]) setFieldErrors((prev) => ({ ...prev, [field]: '' }));
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'android' ? 'height' : 'padding'}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Crear cuenta</Text>
        <Text style={styles.subtitle}>Regístrate para guardar tus pedidos</Text>
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}

        <AppInput
          label="Nombre completo"
          placeholder="Tu nombre"
          autoCapitalize="words"
          maxLength={LIMITS.personName}
          value={name}
          error={fieldErrors.name}
          onChangeText={onChange('name', setName)}
        />
        <AppInput
          label="Correo electrónico"
          placeholder="correo@ejemplo.com"
          keyboardType="email-address"
          autoCorrect={false}
          value={email}
          error={fieldErrors.email}
          onChangeText={onChange('email', setEmail)}
        />
        <AppInput
          label="Nombre de usuario"
          placeholder="ej. juan_perez"
          autoCorrect={false}
          maxLength={30}
          value={username}
          error={fieldErrors.username}
          onChangeText={onChange('username', setUsername)}
        />
        <Text style={styles.helper}>
          3 a 30 caracteres alfanuméricos o guiones bajos. Podrás iniciar sesión
          con tu correo o con este nombre.
        </Text>
        <AppInput
          label="Contraseña"
          placeholder="Mínimo 6, con letras y números"
          secure
          maxLength={LIMITS.passwordMax}
          value={password}
          error={fieldErrors.password}
          onChangeText={onChange('password', setPassword)}
        />
        <AppInput
          label="Confirmar contraseña"
          placeholder="Repite tu contraseña"
          secure
          maxLength={LIMITS.passwordMax}
          value={confirm}
          error={fieldErrors.confirm}
          onChangeText={onChange('confirm', setConfirm)}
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
  notice: {
    backgroundColor: colors.cream,
    color: colors.text,
    borderRadius: 12,
    padding: spacing.md,
    marginBottom: spacing.md,
    textAlign: 'center',
    fontWeight: '600',
  },
  success: { color: '#1B5E20', marginBottom: spacing.sm },
  helper: {
    color: colors.muted,
    fontSize: 12,
    marginTop: -spacing.xs,
    marginBottom: spacing.sm,
  },
});
