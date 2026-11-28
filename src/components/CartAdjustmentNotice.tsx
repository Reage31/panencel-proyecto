import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppButton } from './AppButton';
import type { CartAdjustment } from '../context/CartContext';
import { colors, radius, spacing } from '../theme';

interface Props {
  adjustments: CartAdjustment[];
  onDismiss: () => void;
}

/**
 * Aviso que explica qué productos del carrito se redujeron o se quitaron
 * porque otro cliente apartó las piezas. Desaparece al pulsar "Entendido".
 */
export function CartAdjustmentNotice({ adjustments, onDismiss }: Props) {
  if (adjustments.length === 0) return null;
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Text style={styles.title}>Ajustamos tu carrito</Text>
      {adjustments.map((item) => (
        <Text key={item.productId} style={styles.line}>
          {item.to === 0
            ? `• Se agotó "${item.name}" y lo quitamos (tenías ${item.from}).`
            : `• "${item.name}": ya solo quedan ${item.to}, así que bajamos de ${item.from} a ${item.to}.`}
        </Text>
      ))}
      <AppButton variant="link" title="Entendido" onPress={onDismiss} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: '#FFF4E5',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#F5C27A',
    padding: spacing.md,
    gap: spacing.xs,
  },
  title: { color: colors.text, fontWeight: '900' },
  line: { color: colors.text, fontSize: 13, lineHeight: 19 },
});
