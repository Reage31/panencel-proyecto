import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { OrderPreview } from '../../components/OrderPreview';
import { QrPlaceholder } from '../../components/QrPlaceholder';
import { ExpiryCountdown } from '../../components/ExpiryCountdown';
import { Order } from '../../models/pedido';
import { colors, radius, spacing } from '../../theme';

interface Props {
  order: Order;
  onNewOrder: () => void;
}

export function OrderSuccessScreen({ order, onNewOrder }: Props) {
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.brand}>PANADERÍA</Text>

      <View style={styles.check}>
        <Text style={styles.checkMark}>✓</Text>
      </View>
      <Text style={styles.title}>¡Pedido listo!</Text>
      <Text style={styles.subtitle}>
        Muestra este código en caja para consultar y validar tu pedido.
      </Text>

      <View style={styles.card}>
        <Text style={styles.codeLabel}>CÓDIGO DE TU PEDIDO</Text>
        <Text style={styles.code}>{order.code}</Text>

        <View style={styles.qr}>
          <QrPlaceholder seed={`PANENCEL:ORDER:${order.code}`} />
        </View>
        <Text style={styles.qrCaption}>Presenta este QR en el establecimiento.</Text>
        {order.expiresAt ? (
          <View style={styles.expiry}>
            <ExpiryCountdown deadline={order.expiresAt} label="Recógelo antes de las" />
            <Text style={styles.expiryHint}>
              {order.method === 'tarjeta'
                ? 'Si no llegas a tiempo, te avisaremos para que extiendas el apartado o lo canceles.'
                : 'Si llegas después, el encargado decidirá si todavía puede entregártelo.'}
            </Text>
          </View>
        ) : null}
        <OrderPreview order={order} showCode={false} />
      </View>

      <View style={styles.note}>
        <Text style={styles.noteText}>
          {order.method === 'tarjeta'
            ? 'Pago simulado con fines demostrativos. No se realizó ningún cobro real; el pedido queda marcado como pagado automáticamente.'
            : 'Paga en caja al recoger tu pedido. Guarda una captura de esta pantalla para tener tu código a mano.'}
        </Text>
      </View>

      <AppButton variant="dark" title="Hacer un nuevo pedido" onPress={onNewOrder} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, paddingBottom: spacing.xl },
  brand: { color: colors.text, fontSize: 12, fontWeight: '700', letterSpacing: 2 },
  check: {
    alignSelf: 'center',
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  checkMark: { fontSize: 32, color: colors.text },
  title: { fontSize: 26, fontWeight: '800', color: colors.text, textAlign: 'center', marginTop: spacing.md },
  subtitle: { color: colors.muted, textAlign: 'center', marginTop: 6, marginBottom: spacing.md },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.md },
  codeLabel: { textAlign: 'center', fontSize: 12, fontWeight: '700', letterSpacing: 1.5, color: colors.text, marginTop: spacing.sm },
  code: { textAlign: 'center', fontSize: 34, fontWeight: '800', color: colors.text, marginVertical: spacing.md },
  qr: { alignItems: 'center' },
  expiry: { alignItems: 'center', gap: 4, marginBottom: spacing.sm },
  expiryHint: { color: colors.muted, fontSize: 12, textAlign: 'center' },
  qrCaption: { textAlign: 'center', color: colors.muted, marginVertical: spacing.sm },
  note: { backgroundColor: colors.cream, borderRadius: radius.md, padding: spacing.md, marginVertical: spacing.md },
  noteText: { color: colors.muted },
});
