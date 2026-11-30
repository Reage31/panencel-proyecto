import React, { useState } from 'react';
import {
  CameraView,
  BarcodeScanningResult,
  useCameraPermissions,
} from 'expo-camera';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AppButton } from '../../components/AppButton';
import { OrderPreview } from '../../components/OrderPreview';
import { Order } from '../../models/pedido';
import { ExpiryCountdown, formatTime } from '../../components/ExpiryCountdown';
import { colors, radius, spacing } from '../../theme';

type ScreenMode = 'list' | 'scanner' | 'detail';

interface Props {
  orders: Order[];
  loading: boolean;
  error: string;
  /** Recarga los pedidos y devuelve la lista nueva (o null si falló). */
  onRefresh: () => Promise<Order[] | null>;
  /** Devuelve true si el pago se confirmó en el servidor. */
  onConfirmCashPayment: (code: string) => Promise<boolean>;
  /**
   * Devuelve true si el pedido se marcó como entregado en el servidor.
   * acceptExpired: el admin acepta un pedido en efectivo que ya expiró.
   */
  onMarkCompleted: (code: string, qrCode: string, acceptExpired?: boolean) => Promise<boolean>;
  /** Cancela (rechaza) un pedido. Devuelve true si se logró. */
  onCancelOrder: (code: string) => Promise<boolean>;
  /** Códigos que el admin ya escaneó o tecleó (el más reciente primero). */
  scannedCodes: string[];
  /** Se llama cada vez que se escanea o teclea un código válido. */
  onScanned: (code: string) => void;
}

const QR_PREFIX = 'PANENCEL:ORDER:';
const CODE_PREFIX = 'PN-';

const currency = (amount: number) => `$${amount.toFixed(2)} MXN`;

type Feedback = { kind: 'success' | 'error'; message: string } | null;

const fulfillmentLabels: Record<Order['fulfillmentStatus'], string> = {
  pending: 'Apartado',
  preparing: 'En preparación',
  ready: 'Listo para entregar',
  completed: 'Entregado',
  cancelled: 'Cancelado',
  expired: 'Expirado',
};

function stripQrPrefix(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith(QR_PREFIX) ? trimmed.slice(QR_PREFIX.length) : trimmed;
}

/**
 * Normaliza lo que teclea o escanea el admin: quita el prefijo del QR,
 * espacios y pasa a mayúsculas. Si escribe solo los 10 caracteres sin
 * "PN-", se lo agrega.
 */
function normalizeOrderCode(raw: string): string {
  const code = stripQrPrefix(raw).replace(/\s+/g, '').toUpperCase();
  if (!code) return '';
  return code.startsWith(CODE_PREFIX) ? code : `${CODE_PREFIX}${code}`;
}

/**
 * Indica si un pedido ya pasó su hora límite, aunque el servidor todavía
 * no lo haya marcado como expirado (la tarea de Cron corre cada 5 s).
 */
function isPastDue(order: Order): boolean {
  if (order.fulfillmentStatus === 'expired') return true;
  return (
    order.fulfillmentStatus === 'pending' &&
    !!order.expiresAt &&
    new Date(order.expiresAt).getTime() <= Date.now()
  );
}

export function OrdersScreen({
  orders,
  loading,
  error,
  onRefresh,
  onConfirmCashPayment,
  onMarkCompleted,
  onCancelOrder,
  scannedCodes,
  onScanned,
}: Props) {
  const [mode, setMode] = useState<ScreenMode>('list');
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [hasScanned, setHasScanned] = useState(false);
  const [scanMessage, setScanMessage] = useState('');
  const [quickCode, setQuickCode] = useState('');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pulling, setPulling] = useState(false);

  const selectedOrder = orders.find((order) => order.code === selectedCode);
  // Pedidos escaneados con sus datos actuales (se omiten los que aún no cargan).
  const scannedOrders = scannedCodes
    .map((code) => orders.find((order) => order.code === code))
    .filter((order): order is Order => !!order);

  // Deslizar hacia abajo: recarga los pedidos para ver su estado actual.
  const handlePull = async () => {
    setPulling(true);
    try {
      await onRefresh();
    } finally {
      setPulling(false);
    }
  };

  /**
   * Busca el pedido del código escaneado o tecleado y abre su vista previa.
   * Si no está en la lista (por ejemplo, se hizo hace un momento), la
   * recarga desde el servidor y lo busca de nuevo.
   */
  const openByCode = async (raw: string) => {
    if (searching) return;
    const code = normalizeOrderCode(raw);
    if (!code) {
      setFeedback({ kind: 'error', message: 'Ingresa el código del pedido.' });
      return;
    }
    if (!/^PN-[A-Z0-9]{10}$/.test(code)) {
      setFeedback({
        kind: 'error',
        message: 'El código debe tener el formato PN- seguido de 10 letras o números. Ejemplo: PN-1A2B3C4D5E',
      });
      return;
    }

    let order = orders.find((item) => item.code === code);
    if (!order) {
      setSearching(true);
      try {
        const latest = await onRefresh();
        if (!latest) {
          setFeedback({
            kind: 'error',
            message: 'No se pudo actualizar la lista de pedidos. Revisa tu conexión e inténtalo de nuevo.',
          });
          return;
        }
        order = latest.find((item) => item.code === code);
      } finally {
        setSearching(false);
      }
    }
    if (!order) {
      setFeedback({
        kind: 'error',
        message: `No existe ningún pedido con el código ${code}. Revisa que esté bien escrito.`,
      });
      return;
    }

    setQuickCode('');
    setFeedback(null);
    onScanned(order.code);
    setSelectedCode(order.code);
    setMode('detail');
  };

  const openScanner = () => {
    setHasScanned(false);
    setScanMessage('');
    setFeedback(null);
    setMode('scanner');
  };

  const handleScan = ({ data }: BarcodeScanningResult) => {
    if (hasScanned) return;
    setHasScanned(true);

    const code = normalizeOrderCode(data);
    if (!/^PN-[A-Z0-9]{10}$/.test(code)) {
      setScanMessage('Este código QR no contiene un código válido de pedido PANENCEL.');
      return;
    }
    // Vuelve a la lista y abre la vista previa del pedido escaneado.
    setMode('list');
    void openByCode(code);
  };

  const backToList = () => {
    setSelectedCode(null);
    setMode('list');
  };

  /**
   * Ejecuta una acción sobre el pedido abierto (entregar, aceptar o
   * rechazar) y, si sale bien, vuelve a la lista con un mensaje.
   */
  const runAction = async (action: () => Promise<boolean>, successMessage: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const done = await action();
      if (done) {
        setFeedback({ kind: 'success', message: successMessage });
        backToList();
      }
    } finally {
      setBusy(false);
    }
  };

  // ── Modo escáner ─────────────────────────────────────────────────────────
  if (mode === 'scanner') {
    return (
      <View style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.title}>Escanear pedido</Text>
          <Text style={styles.subtitle}>Enfoca el código QR del cliente.</Text>
        </View>
        {!permission ? (
          <Text style={styles.permissionText}>Comprobando permiso de cámara…</Text>
        ) : !permission.granted ? (
          <View style={styles.permission}>
            <Text style={styles.permissionText}>
              Necesitamos permiso de cámara para leer el QR del pedido.
            </Text>
            <AppButton title="Permitir cámara" onPress={requestPermission} />
          </View>
        ) : (
          <View style={styles.cameraFrame}>
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={hasScanned ? undefined : handleScan}
            />
            <View pointerEvents="none" style={styles.scanOverlay}>
              <View style={styles.scanWindow} />
              <Text style={styles.scanHint}>Alinea el QR dentro del recuadro</Text>
            </View>
          </View>
        )}
        {scanMessage ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{scanMessage}</Text>
            <AppButton title="Intentar de nuevo" onPress={openScanner} />
          </View>
        ) : null}
        <View style={styles.bottomAction}>
          <AppButton variant="link" title="Volver a pedidos" onPress={backToList} />
        </View>
      </View>
    );
  }

  // ── Vista previa del pedido escaneado ────────────────────────────────────
  if (mode === 'detail' && selectedOrder) {
    const order = selectedOrder;
    const pastDue = isPastDue(order);
    const open = order.fulfillmentStatus === 'pending' && !pastDue;
    const cashPending = order.method === 'efectivo' && order.paymentStatus === 'pending';

    return (
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable onPress={backToList} accessibilityRole="button">
          <Text style={styles.back}>‹ Volver a pedidos</Text>
        </Pressable>
        <Text style={styles.title}>Pedido {order.code}</Text>
        <Text style={styles.subtitle}>
          Estado: {fulfillmentLabels[order.fulfillmentStatus]} · Pago en{' '}
          {order.method === 'efectivo' ? 'efectivo' : 'tarjeta'}
        </Text>
        {open && order.expiresAt ? (
          <ExpiryCountdown deadline={order.expiresAt} label="Vence a las" />
        ) : null}

        <OrderPreview order={order} showCode={false} />

        {/* Apartado vigente: se entrega aquí mismo. */}
        {open ? (
          <View style={styles.actions}>
            {cashPending ? (
              <Text style={styles.note}>
                {`Cobra ${currency(order.total)} en efectivo antes de entregar.`}
              </Text>
            ) : null}
            <AppButton
              title={
                busy ? 'Entregando…' : cashPending ? 'Cobrado y entregar' : 'Marcar como entregado'
              }
              disabled={busy}
              onPress={() =>
                void runAction(async () => {
                  if (cashPending && !(await onConfirmCashPayment(order.code))) return false;
                  return onMarkCompleted(order.code, order.code);
                }, `Pedido ${order.code} entregado.`)
              }
            />
            <AppButton
              variant="link"
              title="Cancelar pedido"
              disabled={busy}
              onPress={() =>
                Alert.alert('¿Cancelar pedido?', `Se devolverán las existencias de ${order.code}.`, [
                  { text: 'No', style: 'cancel' },
                  {
                    text: 'Sí, cancelar',
                    style: 'destructive',
                    onPress: () =>
                      void runAction(() => onCancelOrder(order.code), `Pedido ${order.code} cancelado.`),
                  },
                ])
              }
            />
          </View>
        ) : null}

        {/* Efectivo expirado: el admin decide. */}
        {pastDue && order.method === 'efectivo' ? (
          <View style={styles.actions}>
            <Text style={styles.note}>
              {`Expiró a las ${order.expiresAt ? formatTime(order.expiresAt) : '—'}. Si lo aceptas, se vuelven a apartar las piezas (si todavía hay) y se cobran ${currency(order.total)} en efectivo.`}
            </Text>
            <AppButton
              title={busy ? 'Procesando…' : 'Aceptar y cobrar'}
              disabled={busy}
              onPress={() =>
                void runAction(
                  () => onMarkCompleted(order.code, order.code, true),
                  `Pedido ${order.code} aceptado y entregado.`,
                )
              }
            />
            <AppButton
              variant="link"
              title="Rechazar pedido"
              disabled={busy}
              onPress={() =>
                void runAction(() => onCancelOrder(order.code), `Pedido ${order.code} rechazado y cancelado.`)
              }
            />
          </View>
        ) : null}

        {pastDue && order.method === 'tarjeta' ? (
          <Text style={styles.note}>
            Expiró. El cliente todavía puede extenderlo o cancelarlo desde su app; vuelve a
            escanearlo si lo extiende.
          </Text>
        ) : null}

        {order.fulfillmentStatus === 'completed' ? (
          <Text style={styles.note}>Este pedido ya fue entregado.</Text>
        ) : null}
        {order.fulfillmentStatus === 'cancelled' ? (
          <Text style={styles.note}>
            Este pedido fue cancelado
            {order.paymentStatus === 'refunded' ? ' y se devolvió el pago (simulado).' : '.'}
          </Text>
        ) : null}
      </ScrollView>
    );
  }

  // ── Pantalla principal: escáner, código y pedidos escaneados ─────────────
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          onRefresh={() => void handlePull()}
          colors={[colors.primary]}
          tintColor={colors.primary}
        />
      }
    >
      <Text style={styles.title}>Pedidos</Text>
      <Text style={styles.subtitle}>
        Escanea el QR del cliente o escribe su código para ver el pedido y entregarlo.
      </Text>
      <AppButton title="Escanear código QR" onPress={openScanner} />

      <View style={styles.quickCard}>
        <Text style={styles.quickLabel}>O ingresa el código del pedido</Text>
        <TextInput
          value={quickCode}
          onChangeText={(value) => {
            setQuickCode(value);
            setFeedback(null);
          }}
          onSubmitEditing={() => void openByCode(quickCode)}
          placeholder="PN-XXXXXXXXXX"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="search"
          editable={!searching}
          style={styles.input}
          accessibilityLabel="Código del pedido"
        />
        <AppButton
          variant="dark"
          title={searching ? 'Buscando…' : 'Ver pedido'}
          onPress={() => void openByCode(quickCode)}
          disabled={searching}
        />
      </View>

      {feedback ? (
        <View style={feedback.kind === 'success' ? styles.successBox : styles.errorBox}>
          <Text style={feedback.kind === 'success' ? styles.successText : styles.errorText}>
            {feedback.message}
          </Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <AppButton title="Reintentar" onPress={() => void onRefresh()} />
        </View>
      ) : null}

      <Text style={styles.sectionTitle}>Pedidos escaneados</Text>
      {scannedOrders.length === 0 ? (
        <Text style={styles.empty}>
          {loading
            ? 'Cargando pedidos…'
            : 'Aún no has escaneado pedidos. Aquí aparecerán los que escanees o escribas.'}
        </Text>
      ) : (
        scannedOrders.map((order) => (
          <Pressable
            key={order.code}
            onPress={() => {
              setSelectedCode(order.code);
              setMode('detail');
            }}
            accessibilityRole="button"
            accessibilityLabel={`Ver pedido ${order.code}`}
            style={styles.orderCard}
          >
            <OrderPreview order={order} />
            <Text style={styles.fulfillment}>
              Estado: {fulfillmentLabels[order.fulfillmentStatus]}
            </Text>
            {order.fulfillmentStatus === 'pending' && order.expiresAt ? (
              <View style={styles.listExpiry}>
                <ExpiryCountdown deadline={order.expiresAt} label="Vence a las" />
              </View>
            ) : null}
            <Text style={styles.openHint}>Toca para ver el pedido</Text>
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: spacing.lg, gap: spacing.md },
  content: { padding: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  header: { gap: spacing.xs },
  title: { color: colors.text, fontSize: 28, fontWeight: '900' },
  subtitle: { color: colors.muted, lineHeight: 21 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: spacing.sm },
  orderCard: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.lg,
    padding: spacing.sm,
    gap: spacing.sm,
  },
  fulfillment: { color: colors.text, fontWeight: '700', paddingHorizontal: spacing.sm },
  listExpiry: { paddingHorizontal: spacing.sm },
  openHint: {
    color: colors.primaryDark,
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.sm,
  },
  empty: { color: colors.muted, paddingVertical: spacing.lg, textAlign: 'center', lineHeight: 21 },
  permission: { gap: spacing.md },
  permissionText: { color: colors.text, lineHeight: 22 },
  cameraFrame: {
    minHeight: 340,
    flex: 1,
    overflow: 'hidden',
    borderRadius: radius.lg,
    backgroundColor: '#171717',
  },
  camera: { flex: 1 },
  scanOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  scanWindow: {
    width: 240,
    height: 240,
    borderColor: '#FFFFFF',
    borderWidth: 3,
    borderRadius: radius.md,
  },
  scanHint: {
    color: '#FFFFFF',
    backgroundColor: '#00000099',
    overflow: 'hidden',
    padding: spacing.sm,
    borderRadius: radius.sm,
  },
  bottomAction: { marginTop: 'auto' },
  back: { color: colors.primaryDark, fontSize: 16, fontWeight: '800' },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
  note: { color: colors.text, lineHeight: 21 },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontSize: 18,
    letterSpacing: 1.5,
    color: colors.text,
  },
  quickCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  quickLabel: { color: colors.text, fontWeight: '700' },
  errorBox: {
    backgroundColor: '#FDECEA',
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.md,
  },
  errorText: { color: '#B71C1C', fontWeight: '700' },
  successBox: {
    backgroundColor: '#E8F5E9',
    borderRadius: radius.md,
    padding: spacing.md,
  },
  successText: { color: colors.success, fontWeight: '700' },
});
