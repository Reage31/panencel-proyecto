import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AppButton } from '../components/AppButton';
import { useAuth } from '../context/AuthContext';
import { changePassword } from '../repositories/repositoryauth';
import { updateProfile } from '../repositories/repositoryperfil';
import { colors, radius, spacing } from '../theme';
import { FieldError } from '../components/AppInput';
import { classifyError } from '../supabase/servererrors';
import {
  FieldErrors,
  LIMITS,
  isValid,
  validateNewPassword,
  validatePasswordConfirm,
  validatePersonName,
  validateUsername,
} from '../supabase/localerrors';

type ProfileField = 'fullName' | 'username' | 'newPassword' | 'confirmPassword';

interface Props {
  onBack: () => void;
}

export function PerfilScreen({ onBack }: Props) {
  const { user, refreshProfile } = useAuth();

  const [fullName, setFullName] = useState(user?.name ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [errors, setErrors] = useState<FieldErrors<ProfileField>>({});

  // Al escribir se borra el error de ese campo.
  const edit = (field: ProfileField, setter: (value: string) => void) => (value: string) => {
    setter(value);
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const handleSaveProfile = async () => {
    const trimmedUser = username.trim();
    const nextErrors: FieldErrors<ProfileField> = {
      fullName: validatePersonName(fullName),
      username: validateUsername(trimmedUser, false),
    };
    setErrors((prev) => ({ ...prev, ...nextErrors }));
    if (!isValid(nextErrors)) return;
    // Si no cambió nada, no tiene caso llamar al servidor.
    if (fullName.trim() === (user?.name ?? '') && trimmedUser === (user?.username ?? '')) {
      Alert.alert('Sin cambios', 'No modificaste tu nombre ni tu nombre de usuario.');
      return;
    }
    setSavingProfile(true);
    try {
      await updateProfile(
        fullName.trim(),
        trimmedUser || null,
      );
      await refreshProfile();
      Alert.alert('Listo', 'Tus datos se actualizaron correctamente.');
    } catch (cause) {
      Alert.alert('No se pudo guardar', classifyError(cause).message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async () => {
    const nextErrors: FieldErrors<ProfileField> = {
      newPassword: validateNewPassword(newPassword),
      confirmPassword: validatePasswordConfirm(newPassword, confirmPassword),
    };
    setErrors((prev) => ({ ...prev, ...nextErrors }));
    if (!isValid(nextErrors)) return;
    setSavingPassword(true);
    try {
      await changePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      Alert.alert('Listo', 'Tu contraseña se actualizó.');
    } catch (cause) {
      Alert.alert('No se pudo cambiar la contraseña', classifyError(cause).message);
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Pressable onPress={onBack} accessibilityRole="button">
        <Text style={styles.back}>‹ Volver</Text>
      </Pressable>
      <Text style={styles.title}>Perfil</Text>
      <Text style={styles.subtitle}>
        Actualiza tu nombre, nombre de usuario o contraseña.
      </Text>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Datos personales</Text>

        <Text style={styles.label}>Correo</Text>
        <Text style={styles.readonly}>{user?.email || '—'}</Text>

        <Text style={styles.label}>Nombre</Text>
        <TextInput
          value={fullName}
          onChangeText={edit('fullName', setFullName)}
          placeholder="Tu nombre"
          placeholderTextColor={colors.textMuted}
          maxLength={LIMITS.personName}
          style={[styles.input, !!errors.fullName && styles.inputError]}
        />
        <FieldError message={errors.fullName} />

        <Text style={styles.label}>Nombre de usuario</Text>
        <TextInput
          value={username}
          onChangeText={edit('username', setUsername)}
          placeholder="Ej. juan_perez"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={30}
          style={[styles.input, !!errors.username && styles.inputError]}
        />
        <FieldError message={errors.username} />
        <Text style={styles.helper}>
          Con esto podrás iniciar sesión en lugar de tu correo. 3 a 30 caracteres
          alfanuméricos o guiones bajos.
        </Text>

        <View style={{ marginTop: spacing.md }}>
          <AppButton
            title={savingProfile ? 'Guardando…' : 'Guardar datos'}
            onPress={handleSaveProfile}
            disabled={savingProfile}
          />
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Cambiar contraseña</Text>

        <Text style={styles.label}>Nueva contraseña</Text>
        <TextInput
          value={newPassword}
          onChangeText={edit('newPassword', setNewPassword)}
          placeholder="Mínimo 6, con letras y números"
          placeholderTextColor={colors.textMuted}
          secureTextEntry
          maxLength={LIMITS.passwordMax}
          style={[styles.input, !!errors.newPassword && styles.inputError]}
        />
        <FieldError message={errors.newPassword} />

        <Text style={styles.label}>Confirmar contraseña</Text>
        <TextInput
          value={confirmPassword}
          onChangeText={edit('confirmPassword', setConfirmPassword)}
          placeholder="Repite la nueva contraseña"
          placeholderTextColor={colors.textMuted}
          secureTextEntry
          maxLength={LIMITS.passwordMax}
          style={[styles.input, !!errors.confirmPassword && styles.inputError]}
        />
        <FieldError message={errors.confirmPassword} />

        <View style={{ marginTop: spacing.md }}>
          <AppButton
            variant="dark"
            title={savingPassword ? 'Actualizando…' : 'Cambiar contraseña'}
            onPress={handleChangePassword}
            disabled={savingPassword}
          />
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  back: { color: colors.primaryDark, fontSize: 16, fontWeight: '800' },
  title: { color: colors.text, fontSize: 28, fontWeight: '900' },
  subtitle: { color: colors.muted, lineHeight: 21 },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: spacing.sm,
  },
  label: {
    color: colors.text,
    fontWeight: '700',
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  readonly: {
    color: colors.textMuted,
    fontWeight: '600',
  },
  input: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontSize: 15,
    color: colors.text,
  },
  inputError: { borderColor: colors.danger, borderWidth: 1.5 },
  helper: {
    marginTop: spacing.xs,
    color: colors.textMuted,
    fontSize: 12,
  },
});