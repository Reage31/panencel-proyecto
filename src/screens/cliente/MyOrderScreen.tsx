import React, { useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppButton } from '../../components/AppButton';
import { QrPlaceholder } from '../../components/QrPlaceholder';
import { ExpiryCountdown, formatTime, useNow } from '../../components/ExpiryCountdown';
import { Order, OrderSettings } from '../../models/pedido';
import { colors, radius, spacing } from '../../theme';

interface Props {
  orders: Order[];
  loading: boolean;
  error: string;
  onRefresh: () => Promise<unknown> | void;
  onBack: () => void;
  settings: OrderSettings;
  /** Extiende un pedido con tarjeta expirado. Devuelve true si se logró. */
  onExtend: (code: string) => Promise<boolean>;
  /** Cancela un pedido. Devuelve true si se logró. */
  onCancel: (code: string) => Promise<boolean>;
  /** true si el usuario no dio permiso de notificaciones. */
  notificationsBlocked?: boolean;
  /** Si no hubo internet: hora en que se guardaron los pedidos que se muestran. */
  cachedAt?: string | null;
}

const fulfillmentLabels: Record<Order['fulfillmentStatus'], string> = {
  pending: 'Apartado',
  preparing: 'En preparación',
  ready: 'Listo para entregar',
  completed: 'Entregado',
  cancelled: 'Cancelado',
  expired: 'Expirado',
};

const cancelReasonLabels: Record<NonNullable<Order['cancelReason']>, string> = {
  cliente: 'Lo cancelaste tú.',
  admin: 'Lo canceló la panadería.',
  sin_respuesta: 'Se canceló porque no respondiste a tiempo.',
  expiracion: 'Se canceló porque expiró después de las extensiones permitidas.',
};

const money = (n: number) => `$${n.toFixed(2)}`;

/** Texto del estado del pago. */
function paymentLabel(order: Order): string {
  switch (order.paymentStatus) {
    case 'paid':
      return 'Pagado';
    case 'refunded':
      return 'Devuelto';
    case 'failed':
      return 'Sin cobro';
    default:
      return 'Pendiente';
  }
}

export function MyOrderScreen({
  orders,
  loading,
  error,
  onRefresh,
  onBack,
  settings,
  onExtend,
  onCancel,
  notificationsBlocked = false,
  cachedAt = null,
}: Props) {
  const [qrVisibleFor, setQrVisibleFor] = useState<Order | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);

  // Ejecuta extender o cancelar sin permitir dos toques seguidos.
  const runAction = async (code: string, action: (code: string) => Promise<boolean>) => {
    setBusyCode(code);
    try {
      await action(code);
    } finally {
      setBusyCode(null);
    }
  };

  // Pide confirmación antes de cancelar y explica qué pasa con el dinero.
  const confirmCancel = (order: Order) => {
    const refund =
      order.paymentStatus === 'paid'
        ? `\n\nSe te devolverán ${money(order.total)} (simulado).`
        : '';
    Alert.alert('¿Cancelar pedido?', `Pedido ${order.code}.${refund}`, [
      { text: 'No', style: 'cancel' },
      {
        text: 'Sí, cancelar',
        style: 'destructive',
        onPress: () => void runAction(order.code, onCancel),
      },
    ]);
  };
  const [pulling, setPulling] = useState(false);

  // Deslizar hacia abajo: recarga los pedidos para ver su estado actual.
  const handlePull = async () => {
    setPulling(true);
    try {
      await onRefresh();
    } finally {
      setPulling(false);
    }
  };

  // El QR sirve mientras el apartado está vigente, o si expiró en efectivo
  // (el encargado decide al escanearlo).
  const canShowQr = (order: Order) =>
    (order.fulfillmentStatus === 'pending' && !pastDue(order)) ||
    (pastDue(order) && order.method === 'efectivo');

  // Se puede cancelar mientras no se haya entregado ni cancelado.
  const canCancel = (order: Order) =>
    order.fulfillmentStatus === 'pending' || order.fulfillmentStatus === 'expired';

  // Hora actual, actualizada cada segundo mientras haya pedidos abiertos.
  const now = useNow(
    orders.some((order) => order.fulfillmentStatus === 'pending' || order.fulfillmentStatus === 'expired'),
  );

  // Ya pasó la hora límite, aunque el servidor todavía no lo marque.
  const pastDue = (order: Order) =>
    order.fulfillmentStatus === 'expired' ||
    (order.fulfillmentStatus === 'pending' &&
      !!order.expiresAt &&
      new Date(order.expiresAt).getTime() <= now);

  // Hasta cuándo puede responder: el plazo del servidor o, si aún no lo
  // marca, la hora de expiración más el tiempo para responder.
  const decisionDeadline = (order: Order): string | null => {
    if (order.decisionDeadline) return order.decisionDeadline;
    if (!order.expiresAt) return null;
    return new Date(new Date(order.expiresAt).getTime() + settings.decisionSeconds * 1000).toISOString();
  };

  // Un pedido con tarjeta vencido espera respuesta (extender o cancelar).
  const awaitingDecision = (order: Order) => {
    const deadline = decisionDeadline(order);
    return (
      order.method === 'tarjeta' &&
      pastDue(order) &&
      order.extensionsUsed < settings.maxExtensions &&
      !!deadline &&
      new Date(deadline).getTime() > now
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={() => void handlePull()}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
      >
        <Pressable onPress={onBack} accessibilityRole="button">
          <Text style={styles.back}>‹ Volver al menú</Text>
        </Pressable>

        <Text style={styles.title}>Mis pedidos</Text>
        <Text style={styles.subtitle}>
          Aquí puedes consultar el estado de tus pedidos y volver a mostrar el QR.
        </Text>

        <AppButton variant="link" title="Actualizar" onPress={() => void onRefresh()} />

        {notificationsBlocked ? (
          <View style={styles.decisionBox}>
            <Text style={styles.decisionTitle}>Notificaciones desactivadas</Text>
            <Text style={styles.decisionText}>
              Actívalas para recibir el aviso cuando tu apartado esté por vencer y poder extenderlo.
            </Text>
            <AppButton
              variant="dark"
              title="Abrir ajustes"
              onPress={() => void Linking.openSettings()}
            />
          </View>
        ) : null}

        {/* Sin internet: se muestran los pedidos guardados en el teléfono. */}
        {cachedAt ? (
          <View style={styles.offlineBox}>
            <Text style={styles.offlineTitle}>Sin conexión</Text>
            <Text style={styles.offlineText}>
              {`Mostramos tus pedidos guardados en el teléfono (actualizados a las ${formatTime(cachedAt)}). Tu código QR funciona igual en la panadería. Desliza hacia abajo para actualizar cuando vuelva la señal.`}
            </Text>
          </View>
        ) : null}

        {loading && !cachedAt ? <Text style={styles.empty}>Cargando pedidos…</Text> : null}
        {error && !cachedAt ? (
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
                    : order.fulfillmentStatus === 'cancelled' ||
                        order.fulfillmentStatus === 'expired'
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
              {paymentLabel(order)}
            </Text>

            {order.fulfillmentStatus === 'pending' && order.expiresAt && !pastDue(order) ? (
              <ExpiryCountdown deadline={order.expiresAt} label="Recógelo antes de las" />
            ) : null}

            {order.method === 'tarjeta' &&
            pastDue(order) &&
            order.fulfillmentStatus === 'pending' &&
            order.extensionsUsed >= settings.maxExtensions ? (
              <Text style={styles.note}>
                {`Tu apartado expiró y ya no quedan extensiones. Se cancelará en unos segundos y te devolveremos ${money(order.total)} (simulado).`}
              </Text>
            ) : null}

            {awaitingDecision(order) ? (
              <View style={styles.decisionBox}>
                <Text style={styles.decisionTitle}>Tu apartado expiró</Text>
                <ExpiryCountdown
                  deadline={decisionDeadline(order) as string}
                  label="Decide antes de las"
                  expiredLabel="Se terminó el tiempo a las"
                />
                <Text style={styles.decisionText}>
                  {order.extensionsUsed < settings.maxExtensions
                    ? `Puedes extenderlo ${settings.extensionSeconds} segundos más (te quedan ${
                        settings.maxExtensions - order.extensionsUsed
                      } de ${settings.maxExtensions}) o cancelarlo. Si no respondes, se cancelará y se devolverá tu dinero.`
                    : 'Ya no quedan extensiones.'}
                </Text>
                {order.extensionsUsed < settings.maxExtensions ? (
                  <AppButton
                    title={busyCode === order.code ? 'Extendiendo…' : `Extender ${settings.extensionSeconds} s`}
                    onPress={() => void runAction(order.code, onExtend)}
                    disabled={busyCode === order.code}
                  />
                ) : null}
              </View>
            ) : null}

            {pastDue(order) && order.method === 'efectivo' ? (
              <Text style={styles.note}>
                {`Expiró a las ${order.expiresAt ? formatTime(order.expiresAt) : '—'}. Si pasas a recogerlo, el encargado decidirá si todavía puede entregártelo.`}
              </Text>
            ) : null}

            {order.fulfillmentStatus === 'cancelled' ? (
              <Text style={styles.note}>
                {order.cancelReason ? cancelReasonLabels[order.cancelReason] : 'Pedido cancelado.'}
                {order.paymentStatus === 'refunded'
                  ? ` Te devolvimos ${money(order.total)} (simulado).`
                  : ''}
              </Text>
            ) : null}

            {order.fulfillmentStatus === 'completed' ? (
              <Text style={styles.deliveredNote}>Este pedido ya fue entregado.</Text>
            ) : null}

            {canShowQr(order) ? (
              <View style={styles.cardAction}>
                <AppButton title="Ver código QR" onPress={() => setQrVisibleFor(order)} />
              </View>
            ) : null}

            {canCancel(order) ? (
              <AppButton
                variant="link"
                title={busyCode === order.code ? 'Procesando…' : 'Cancelar pedido'}
                onPress={() => confirmCancel(order)}
                disabled={busyCode === order.code}
              />
            ) : null}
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
  note: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  offlineBox: { backgroundColor: '#FFF4E5', borderRadius: radius.md, padding: spacing.md, gap: 4 },
  offlineTitle: { color: colors.text, fontWeight: '900' },
  offlineText: { color: colors.text, fontSize: 13, lineHeight: 19 },
  decisionBox: {
    backgroundColor: '#FDECEA',
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  decisionTitle: { color: '#B71C1C', fontWeight: '900' },
  decisionText: { color: colors.text, fontSize: 13, lineHeight: 19 },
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