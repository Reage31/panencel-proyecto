import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppButton } from '../../components/AppButton';
import { QrPlaceholder } from '../../components/QrPlaceholder';
import { Order } from '../../models/pedido';
import { colors, radius, spacing } from '../../theme';

interface Props {
  orders: Order[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onBack: () => void;
}

const fulfillmentLabels: Record<Order['fulfillmentStatus'], string> = {
  pending: 'Por preparar',
  preparing: 'En preparación',
  ready: 'Listo para entregar',
  completed: 'Entregado',
  cancelled: 'Cancelado',
};

const money = (n: number) => `$${n.toFixed(2)}`;

export function MyOrderScreen({
  orders,
  loading,
  error,
  onRefresh,
  onBack,
}: Props) {
  const [qrVisibleFor, setQrVisibleFor] = useState<Order | null>(null);

  const canShowQr = (order: Order) =>
    order.fulfillmentStatus !== 'completed' &&
    order.fulfillmentStatus !== 'cancelled';

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable onPress={onBack} accessibilityRole="button">
          <Text style={styles.back}>‹ Volver al menú</Text>
        </Pressable>

        <Text style={styles.title}>Mis pedidos</Text>
        <Text style={styles.subtitle}>
          Aquí puedes consultar el estado de tus pedidos y volver a mostrar el QR.
        </Text>

        <AppButton variant="link" title="Actualizar" onPress={onRefresh} />

        {loading ? <Text style={styles.empty}>Cargando pedidos…</Text> : null}
        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.error}>{error}</Text>
          </View>
        ) : null}

        {!loading && !error && orders.length === 0 ? (
          <Text style={styles.empty}>Aún no tienes pedidos.</Text>
        ) : null}

        {orders.map((order) => (
          <View key={order.code} style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.code}>{order.code}</Text>
              <Text
                style={[
                  styles.statusTag,
                  order.fulfillmentStatus === 'completed'
                    ? styles.statusDelivered
                    : order.fulfillmentStatus === 'cancelled'
                    ? styles.statusCancelled
                    : styles.statusPending,
                ]}
              >
                {fulfillmentLabels[order.fulfillmentStatus]}
              </Text>
            </View>
            <Text style={styles.meta}>
              {order.count} {order.count === 1 ? 'artículo' : 'artículos'} ·{' '}
              {money(order.total)}
            </Text>
            <Text style={styles.meta}>
              Pago: {order.method === 'efectivo' ? 'Efectivo' : 'Tarjeta'} ·{' '}
              {order.paymentStatus === 'paid' ? 'Pagado' : 'Pendiente'}
            </Text>

            {canShowQr(order) ? (
              <View style={styles.cardAction}>
                <AppButton
                  title="Ver código QR"
                  onPress={() => setQrVisibleFor(order)}
                />
              </View>
            ) : (
              <Text style={styles.deliveredNote}>
                Este pedido ya fue entregado.
              </Text>
            )}
          </View>
        ))}
      </ScrollView>

      <Modal
        visible={qrVisibleFor !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setQrVisibleFor(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            {qrVisibleFor ? (
              <>
                <Text style={styles.modalLabel}>CÓDIGO DE TU PEDIDO</Text>
                <Text style={styles.modalCode}>{qrVisibleFor.code}</Text>
                <View style={styles.qrWrap}>
                  <QrPlaceholder seed={`PANENCEL:ORDER:${qrVisibleFor.code}`} />
                </View>
                <Text style={styles.modalCaption}>
                  Presenta este QR en caja para validar tu pedido.
                </Text>
                <AppButton
                  variant="dark"
                  title="Cerrar"
                  onPress={() => setQrVisibleFor(null)}
                />
              </>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  back: { color: colors.primaryDark, fontSize: 16, fontWeight: '800' },
  title: { color: colors.text, fontSize: 28, fontWeight: '900' },
  subtitle: { color: colors.muted, lineHeight: 21 },
  empty: { color: colors.muted, paddingVertical: spacing.xl, textAlign: 'center' },
  errorBox: {
    backgroundColor: '#FDECEA',
    padding: spacing.md,
    borderRadius: radius.md,
  },
  error: { color: '#B71C1C', fontWeight: '700' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  code: { color: colors.text, fontWeight: '900', fontSize: 16 },
  statusTag: {
    fontSize: 11,
    fontWeight: '900',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
  },
  statusPending: { color: '#0F172A', backgroundColor: '#E0F2FE' },
  statusDelivered: { color: '#1B5E20', backgroundColor: '#E8F5E9' },
  statusCancelled: { color: '#B71C1C', backgroundColor: '#FDECEA' },
  meta: { color: colors.textMuted, fontSize: 13 },
  cardAction: { marginTop: spacing.sm },
  deliveredNote: {
    marginTop: spacing.sm,
    color: colors.muted,
    fontSize: 12,
    fontStyle: 'italic',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: '#00000099',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    width: '100%',
    maxWidth: 380,
  },
  modalLabel: {
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: colors.text,
  },
  modalCode: {
    textAlign: 'center',
    fontSize: 28,
    fontWeight: '900',
    color: colors.text,
  },
  qrWrap: { alignItems: 'center' },
  modalCaption: {
    textAlign: 'center',
    color: colors.muted,
    fontSize: 13,
  },
});