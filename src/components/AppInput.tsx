import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { colors, radius } from '../theme';

interface Props extends TextInputProps {
  label: string;
  secure?: boolean;
  /** Mensaje de error del campo. Si tiene texto, el borde se pone rojo y se muestra debajo. */
  error?: string;
}

export function AppInput({ label, secure, error, ...rest }: Props) {
  const [hidden, setHidden] = useState(true);

  return (
    <View style={styles.wrapper}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.field, !!error && styles.fieldError]}>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.muted}
          secureTextEntry={secure ? hidden : false}
          autoCapitalize="none"
          accessibilityLabel={label}
          accessibilityHint={error || undefined}
          {...rest}
        />
        {secure && (
          <Pressable onPress={() => setHidden((h) => !h)} hitSlop={8}>
            <Text style={styles.toggle}>{hidden ? 'Mostrar' : 'Ocultar'}</Text>
          </Pressable>
        )}
      </View>
      {error ? <FieldError message={error} /> : null}
    </View>
  );
}

/** Texto rojo pequeño que explica qué está mal en un campo. */
export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <Text style={styles.error} accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}

const styles = StyleSheet.create({
  wrapper: { marginBottom: 14 },
  label: { color: colors.text, fontWeight: '600', marginBottom: 6 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
  },
  fieldError: { borderColor: colors.danger, borderWidth: 1.5 },
  input: { flex: 1, paddingVertical: 12, color: colors.text, fontSize: 16 },
  toggle: { color: colors.primary, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600', marginTop: 4 },
});
