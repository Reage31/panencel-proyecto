/**
 * ─────────────────────────────────────────────────────────────────────────
 * Controller de pedidos
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Aquí vive la lógica del checkout, que es la más delicada del proyecto
 *   porque debe garantizar que NO se dupliquen pedidos aunque haya
 *   reintentos por problemas de red. Además maneja las acciones de
 *   administrador (confirmar pago en efectivo, marcar entrega).
 *
 * Estrategia de idempotencia (lo más importante):
 *   1. En el primer intento de checkout, se genera un UUID y se guarda en
 *      pendingRef junto con la "huella" del carrito, y también en
 *      AsyncStorage (sobrevive si la app se cierra).
 *   2. Todos los retries (automáticos o del usuario) con el mismo carrito
 *      reutilizan esa misma clave.
 *   3. El servidor, si recibe dos veces la misma clave para el mismo
 *      cliente, devuelve el pedido existente en lugar de crear uno nuevo.
 *   4. Solo al terminar con éxito, o si el último fallo no fue de red, la
 *      clave se limpia para que un checkout posterior sea un pedido nuevo.
 *
 * Por qué useRef y no useState para la clave:
 *   La clave debe persistir entre retries pero NO debe causar re-renders
 *   al cambiar. useRef es exactamente el caso de uso correcto.
 *
 * Capas que atraviesa:
 *   Pantalla → useOrdersController → repositoryordenes → Supabase (RPC)
 * ─────────────────────────────────────────────────────────────────────────
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Order, OrderSettings, PaymentMethod } from '../models/pedido';
import type { CartLine } from '../context/CartContext';
import {
  OrderStateResult,
  adminCompleteOrder,
  adminConfirmCashPayment,
  cancelOrder,
  createOrder,
  extendOrder,
  getOrderSettings,
  listOrders,
} from '../repositories/repositoryordenes';
import { classifyError } from '../supabase/servererrors';
import { generateUUID, isNetworkError } from '../supabase/async';

// Valores de respaldo si no se pudo leer la configuración del servidor.
// Deben coincidir con las funciones order_*_interval() de la migración.
export const DEFAULT_ORDER_SETTINGS: OrderSettings = {
  holdSeconds: 180,
  extensionSeconds: 60,
  decisionSeconds: 120,
  maxExtensions: 2,
};

// Segundos que se espera después de un vencimiento antes de recargar, para
// dar tiempo a que la tarea de Cron (cada 5 s) lo procese.
const CRON_MARGIN_MS = 6000;

// Dónde se guarda en el teléfono la última lista de pedidos de un cliente,
// para mostrar su QR aunque no haya internet.
const ordersCacheKey = (userId: string) => `panencel:pedidos:${userId}`;

interface CachedOrders {
  savedAt: string;
  orders: Order[];
}

// Dónde se guarda en el teléfono la clave del checkout pendiente.
const PENDING_CHECKOUT_STORAGE = 'panencel:pending-checkout';

interface PendingCheckout {
  key: string;
  signature: string;
}

/**
 * Crea una "huella" del carrito (método de pago + productos y cantidades).
 * Si el cliente reintenta con el mismo carrito, se reutiliza la misma clave
 * y el servidor no duplica el pedido.
 */
function cartSignature(method: PaymentMethod, lines: CartLine[]): string {
  const items = lines
    .map(({ product, qty }) => `${product.id}x${qty}`)
    .sort()
    .join(',');
  return `${method}|${items}`;
}

export interface CartSnapshot {
  lines: CartLine[];
  total: number;
  count: number;
}

/**
 * `cacheUserId`: si se pasa (clientes), la lista se guarda en el teléfono
 * para poder verla sin internet. El admin no la guarda.
 */
export function useOrdersController(enabled: boolean = true, cacheUserId: string | null = null) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Hora en que se guardó la lista que se está mostrando, si viene del
  // teléfono porque no hubo internet (null = datos actuales del servidor).
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [settings, setSettings] = useState<OrderSettings>(DEFAULT_ORDER_SETTINGS);

  // Clave de idempotencia del checkout en curso, junto con la huella del
  // carrito. Vive fuera del state para no causar re-renders y también se
  // guarda en el teléfono para sobrevivir si la app se cierra.
  const pendingRef = useRef<PendingCheckout | null>(null);

  // true si el último intento de pedido falló por red: no sabemos si el
  // servidor lo alcanzó a guardar, así que la clave no se debe borrar.
  const uncertainRef = useRef(false);

  // Recupera la clave pendiente guardada (por si la app se cerró a mitad
  // de un pedido con mala conexión).
  useEffect(() => {
    AsyncStorage.getItem(PENDING_CHECKOUT_STORAGE)
      .then((raw) => {
        if (!raw || pendingRef.current) return;
        const saved = JSON.parse(raw) as PendingCheckout;
        if (saved?.key && saved?.signature) {
          pendingRef.current = saved;
          uncertainRef.current = true;
        }
      })
      .catch(() => undefined);
  }, []);

  /**
   * Carga la lista de pedidos.
   *
   * Para el cliente, RLS filtra automáticamente para que solo vea sus
   * propios pedidos (customer_id = auth.uid()). Para el admin, la misma
   * query devuelve todos los pedidos del sistema, porque la política
   * orders_read_owner_or_admin incluye is_admin() en su condición.
   */
  const refresh = useCallback(async (): Promise<Order[] | null> => {
    if (!enabled) return null;
    setLoading(true);
    setError('');
    try {
      const latest = await listOrders();
      setOrders(latest);
      setCachedAt(null);
      if (cacheUserId) {
        const saved: CachedOrders = { savedAt: new Date().toISOString(), orders: latest };
        void AsyncStorage.setItem(ordersCacheKey(cacheUserId), JSON.stringify(saved)).catch(
          () => undefined,
        );
      }
      return latest;
    } catch (cause) {
      setError(classifyError(cause).message);
      return null;
    } finally {
      setLoading(false);
    }
  }, [enabled, cacheUserId]);

  // Al entrar, muestra de inmediato los pedidos guardados en el teléfono
  // (sirve sin internet); en cuanto responde el servidor se reemplazan.
  useEffect(() => {
    if (!enabled || !cacheUserId) return;
    let active = true;
    AsyncStorage.getItem(ordersCacheKey(cacheUserId))
      .then((raw) => {
        if (!active || !raw) return;
        const saved = JSON.parse(raw) as CachedOrders;
        if (!Array.isArray(saved?.orders)) return;
        setOrders((current) => {
          if (current.length > 0) return current; // el servidor ya respondió
          setCachedAt(saved.savedAt);
          return saved.orders;
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [enabled, cacheUserId]);

  /** Borra del teléfono los pedidos guardados (al cerrar sesión). */
  const forgetCachedOrders = useCallback(async () => {
    if (cacheUserId) await AsyncStorage.removeItem(ordersCacheKey(cacheUserId)).catch(() => undefined);
  }, [cacheUserId]);

  // Lee del servidor los tiempos del apartado (si falla, se usan los de respaldo).
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    getOrderSettings()
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [enabled]);

  // Recarga sola cuando vence el siguiente apartado o plazo de respuesta,
  // para que la pantalla muestre "Expirado" o "Cancelado" sin tocar nada.
  useEffect(() => {
    if (!enabled) return;
    const now = Date.now();
    const deadlines = orders
      .flatMap((order) => {
        if (order.fulfillmentStatus === 'pending' && order.expiresAt) return [order.expiresAt];
        if (order.fulfillmentStatus === 'expired' && order.decisionDeadline) return [order.decisionDeadline];
        return [];
      })
      .map((iso) => new Date(iso).getTime())
      .filter((time) => Number.isFinite(time) && time + CRON_MARGIN_MS > now);
    if (deadlines.length === 0) return;
    const wait = Math.min(...deadlines) + CRON_MARGIN_MS - now;
    // setTimeout no acepta esperas muy largas; más de un día no hace falta.
    if (wait > 24 * 60 * 60 * 1000) return;
    const timer = setTimeout(() => void refresh(), wait);
    return () => clearTimeout(timer);
  }, [enabled, orders, refresh]);

  // Aplica a la lista el estado nuevo de un pedido que devolvió el servidor.
  const applyState = useCallback((state: OrderStateResult) => {
    setOrders((current) =>
      current.map((order) =>
        order.code === state.code
          ? {
              ...order,
              fulfillmentStatus: state.fulfillmentStatus ?? order.fulfillmentStatus,
              paymentStatus: state.paymentStatus ?? order.paymentStatus,
              expiresAt: state.expiresAt,
              extensionsUsed: state.extensionsUsed,
              decisionDeadline: state.decisionDeadline,
              cancelReason: state.cancelReason,
            }
          : order,
      ),
    );
  }, []);

  useEffect(() => {
    // Al cerrar sesión se vacía la lista para que el siguiente usuario del
    // teléfono no vea pedidos ajenos mientras carga los suyos.
    if (!enabled) {
      setOrders([]);
      return;
    }
    void refresh();
  }, [enabled, refresh]);

  /**
   * Limpia la clave de idempotencia del checkout actual.
   *
   * Se llama cuando el usuario abandona el checkout (botón "volver al
   * carrito" o back físico) para que un checkout posterior genere una
   * clave nueva y, si procede, cree un pedido genuinamente nuevo en
   * lugar de devolver el anterior.
   */
  const resetPendingCheckout = useCallback(() => {
    // Si el último intento falló por red, el pedido pudo haberse creado:
    // se conserva la clave para que un reintento con el mismo carrito no
    // lo duplique. Si el carrito cambia, checkout genera una clave nueva.
    if (uncertainRef.current) return;
    pendingRef.current = null;
    void AsyncStorage.removeItem(PENDING_CHECKOUT_STORAGE).catch(() => undefined);
  }, []);

  /**
   * Crea un pedido con el carrito actual y el método de pago elegido.
   *
   * Flujo paso a paso:
   *   1. Si no hay un token de peticion, se genera uno (primer intento).
   *   2. Se llama createOrder con la clave. Los retries internos del
   *      repositorio reutilizan automáticamente la misma clave, así que
   *      el servidor no puede crear pedidos duplicados.
   *   3. Al recibir la respuesta, la clave se limpia para que el próximo
   *      checkout sea independiente.
   *   4. Se construye el Order local combinando la respuesta del servidor
   *      (code real, total real, payment_status real) con el snapshot del
   *      carrito (nombres y detalles que no viajan al servidor).
   *   5. Se agrega al estado local sin duplicar si el pedido ya existía
   *      (esto pasa cuando el retry devolvió el pedido del intento
   *      original, con replayed: true).
   *
   * Sobre payment_status:
   *   Viene del servidor, no se asume localmente. Tarjeta = 'paid'
   *   (simulada, por diseño del proyecto). Efectivo = 'pending' hasta
   *   que el admin confirme el cobro desde su panel.
   */
  const checkout = useCallback(
    async (method: PaymentMethod, cart: CartSnapshot): Promise<Order> => {
      // Reutiliza la clave si el carrito es el mismo del intento anterior;
      // si cambió (otros productos, cantidades o método), genera una nueva.
      const signature = cartSignature(method, cart.lines);
      if (!pendingRef.current || pendingRef.current.signature !== signature) {
        pendingRef.current = { key: generateUUID(), signature };
        void AsyncStorage.setItem(
          PENDING_CHECKOUT_STORAGE,
          JSON.stringify(pendingRef.current),
        ).catch(() => undefined);
      }
      const idempotencyKey = pendingRef.current.key;

      // El repositorio reintenta hasta 3 veces internamente con la misma
      // clave, así que el servidor siempre puede detectar el reintento.
      let result;
      try {
        result = await createOrder(
          cart.lines.map(({ product, qty }) => ({
            product_id: product.id,
            quantity: qty,
          })),
          method,
          idempotencyKey,
        );
      } catch (cause) {
        // Falló por red: no sabemos si se guardó. Se conserva la clave y se
        // intenta recargar "Mis pedidos" por si sí llegó al servidor.
        if (isNetworkError(cause)) {
          uncertainRef.current = true;
          void refresh();
        } else {
          uncertainRef.current = false;
        }
        throw cause;
      }

      // El checkout terminó con éxito. Limpia la clave para que el próximo
      // checkout empiece de cero.
      pendingRef.current = null;
      uncertainRef.current = false;
      void AsyncStorage.removeItem(PENDING_CHECKOUT_STORAGE).catch(() => undefined);

      const newOrder: Order = {
        code: result.code,
        total: result.total_amount,
        count: cart.count,
        method,
        paymentStatus: result.payment_status,
        fulfillmentStatus: result.state.fulfillmentStatus ?? 'pending',
        createdAt: new Date().toISOString(),
        expiresAt: result.state.expiresAt,
        extensionsUsed: result.state.extensionsUsed,
        decisionDeadline: result.state.decisionDeadline,
        cancelReason: result.state.cancelReason,
        items: cart.lines.map(({ product, qty }) => ({
          productId: product.id,
          name: product.name,
          unitPrice: product.price,
          quantity: qty,
        })),
      };

      // Inserta sin duplicar si el pedido ya estaba en la lista (caso
      // replayed). Así un reintento exitoso no produce dos entradas
      // en la UI.
      setOrders((current) => {
        const already = current.some((o) => o.code === newOrder.code);
        return already ? current : [newOrder, ...current];
      });

      return newOrder;
    },
    [refresh],
  );

  /**
   * Confirma el pago en efectivo de un pedido. Solo administradores.
   *
   * La RPC admin_confirm_cash_payment valida is_admin() en el servidor
   * antes de tocar la base. Es idempotente: repetir la llamada no causa
   * daño ni "reabre" un pedido ya pagado. Después del cambio se refresca
   * la lista para reflejar el estado real.
   */
  const confirmCashPayment = useCallback(
    async (code: string) => {
      await adminConfirmCashPayment(code);
      await refresh();
    },
    [refresh],
  );

  /**
   * Marca un pedido como entregado tras verificar el código del QR.
   *
   * El admin debe presentar el código del QR (a mano o escaneado). La RPC
   * admin_complete_order valida en el servidor que `qrCode` coincida con
   * `code`, así que aunque alguien evada la verificación en el cliente,
   * la base rechaza la operación. Es idempotente: si ya estaba completado,
   * devuelve éxito sin cambios.
   */
  const markCompleted = useCallback(
    async (code: string, qrCode: string, acceptExpired: boolean = false) => {
      await adminCompleteOrder(code, qrCode, acceptExpired);
      await refresh();
    },
    [refresh],
  );

  /**
   * El cliente extiende un pedido con tarjeta que ya expiró. Actualiza la
   * lista con la nueva hora límite que calculó el servidor.
   */
  const extend = useCallback(
    async (code: string) => {
      const state = await extendOrder(code);
      applyState(state);
      return state;
    },
    [applyState],
  );

  /**
   * Cancela un pedido (cliente o admin). El servidor devuelve las
   * existencias y, si fue con tarjeta, marca el pago como devuelto.
   */
  const cancel = useCallback(
    async (code: string) => {
      const state = await cancelOrder(code);
      applyState(state);
      return state;
    },
    [applyState],
  );

  return {
    orders,
    loading,
    error,
    refresh,
    checkout,
    confirmCashPayment,
    markCompleted,
    extend,
    cancel,
    settings,
    cachedAt,
    forgetCachedOrders,
    resetPendingCheckout,
  };
}