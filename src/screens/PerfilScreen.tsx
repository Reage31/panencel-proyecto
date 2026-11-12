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

  const handleSaveProfile = async () => {
    if (!fullName.trim()) {
      Alert.alert('Falta el nombre', 'Escribe tu nombre.');
      return;
    }
    const trimmedUser = username.trim();
    if (trimmedUser && !/^[a-zA-Z0-9_]{3,30}$/.test(trimmedUser)) {
      Alert.alert(
        'Nombre de usuario inválido',
        'Debe tener entre 3 y 30 caracteres alfanuméricos o guiones bajos.',
      );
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
      Alert.alert(
        'No se pudo guardar',
        cause instanceof Error ? cause.message : 'Inténtalo de nuevo.',
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async () => {
    if (newPassword.length < 6) {
      Alert.alert('Contraseña corta', 'Usa al menos 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert(
        'Las contraseñas no coinciden',
        'Verifica tu nueva contraseña.',
      );
      return;
    }
    setSavingPassword(true);
    try {
      await changePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      Alert.alert('Listo', 'Tu contraseña se actualizó.');
    } catch (cause) {
      Alert.alert(
        'No se pudo cambiar la contraseña',
        cause instanceof Error ? cause.message : 'Inténtalo de nuevo.',
      );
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
          onChangeText={setFullName}
          placeholder="Tu nombre"
          placeholderTextColor={colors.textMuted}
          maxLength={80}
          style={styles.input}
        />

        <Text style={styles.label}>Nombre de usuario</Text>
        <TextInput
          value={username}
          onChangeText={setUsername}
          placeholder="Ej. juan_perez"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={30}
          style={styles.input}
        />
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
          onChangeText={setNewPassword}
          placeholder="Mínimo 6 caracteres"
          placeholderTextColor={colors.textMuted}
          secureTextEntry
          style={styles.input}
        />

        <Text style={styles.label}>Confirmar contraseña</Text>
        <TextInput
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          placeholder="Repite la nueva contraseña"
          placeholderTextColor={colors.textMuted}
          secureTextEntry
          style={styles.input}
        />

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
  helper: {
    marginTop: spacing.xs,
    color: colors.textMuted,
    fontSize: 12,
  },
});