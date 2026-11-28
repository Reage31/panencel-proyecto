import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppButton } from './AppButton';
import { FieldError } from './AppInput';
import { parseCartQuantity } from '../supabase/localerrors';
import { colors, radius, spacing } from '../theme';

interface Props {
  /** Producto que se edita; si es null, la ventana está cerrada. */
  productName: string | null;
  current: number;
  /** Máximo permitido: existencias disponibles (y 99 como tope). */
  max: number;
  onSave: (qty: number) => void;
  onClose: () => void;
}

/**
 * Ventana para escribir la cantidad de un producto en lugar de tocar "+"
 * muchas veces. Valida que no pase de las existencias. Escribir 0 lo quita.
 */
export function QuantityEditor({ productName, current, max, onSave, onClose }: Props) {
  // `key` en el padre reinicia este estado cada vez que se abre.
  const [text, setText] = useState(current > 0 ? String(current) : '');
  const [error, setError] = useState('');

  // Revisa lo escrito y, si es válido, guarda y cierra.
  const save = () => {
    const { qty, error: problem } = parseCartQuantity(text, max);
    setError(problem);
    if (qty === null) return;
    onSave(qty);
  };

  return (
    <Modal visible={productName !== null} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Cerrar" />
        <View style={styles.card}>
          <Text style={styles.title}>¿Cuántas piezas?</Text>
          <Text style={styles.subtitle}>{productName}</Text>
          <TextInput
            value={text}
            onChangeText={(value) => {
              setText(value.replace(/[^0-9]/g, ''));
              setError('');
            }}
            onSubmitEditing={save}
            keyboardType="number-pad"
            maxLength={3}
            autoFocus
            selectTextOnFocus
            style={[styles.input, !!error && styles.inputError]}
            accessibilityLabel="Cantidad"
          />
          <FieldError message={error} />
          <Text style={styles.hint}>
            {`Disponibles: ${max}${max >= 99 ? ' (máximo por pedido)' : ''}. Escribe 0 para quitarlo.`}
          </Text>
          <View style={styles.actions}>
            <View style={{ flex: 1 }}>
              <AppButton variant="outline" title="Cancelar" onPress={onClose} />
            </View>
            <View style={{ flex: 1 }}>
              <AppButton title="Guardar" onPress={save} />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: colors.overlay },
  card: { backgroundColor: colors.background, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  title: { fontSize: 20, fontWeight: '900', color: colors.text },
  subtitle: { color: colors.textMuted, fontWeight: '700' },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    color: colors.text,
  },
  inputError: { borderColor: colors.danger, borderWidth: 1.5 },
  hint: { color: colors.textMuted, fontSize: 12 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
});
