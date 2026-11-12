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
 *      pendingKeyRef.
 *   2. Todos los retries internos del repositorio reutilizan esa misma
 *      clave.
 *   3. El servidor, si recibe dos veces la misma clave para el mismo
 *      cliente, devuelve el pedido existente en lugar de crear uno nuevo.
 *   4. Al terminar el checkout (bien o mal), la clave se limpia para que
 *      un checkout posterior genere un pedido genuinamente nuevo.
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
import { Order, PaymentMethod } from '../models/pedido';
import type { CartLine } from '../context/CartContext';
import {
  adminCompleteOrder,
  adminConfirmCashPayment,
  createOrder,
  listOrders,
} from '../repositories/repositoryordenes';
import { classifyError } from '../supabase/errors';
import { generateUUID } from '../supabase/async';

export interface CartSnapshot {
  lines: CartLine[];
  total: number;
  count: number;
}

export function useOrdersController(enabled: boolean = true) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Clave de idempotencia del checkout en curso. Vive fuera del state para
  // no causar re-renders; solo necesita persistir entre reintentos.
  const pendingKeyRef = useRef<string | null>(null);

  /**
   * Carga la lista de pedidos.
   *
   * Para el cliente, RLS filtra automáticamente para que solo vea sus
   * propios pedidos (customer_id = auth.uid()). Para el admin, la misma
   * query devuelve todos los pedidos del sistema, porque la política
   * orders_read_owner_or_admin incluye is_admin() en su condición.
   */
  const refresh = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError('');
    try {
      setOrders(await listOrders());
    } catch (cause) {
      setError(classifyError(cause).message);
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /**
   * Limpia la clave de idempotencia del checkout actual.
   *
   * Se llama cuando el usuario abandona el checkout (botón "volver al
   * carrito" o back físico) para que un checkout posterior genere una
   * clave nueva y, si procede, cree un pedido genuinamente nuevo en
   * lugar de devolver el anterior.
   */
  const resetPendingCheckout = useCallback(() => {
    pendingKeyRef.current = null;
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
      // Genera clave solo si no hay una en curso (primer intento).
      if (!pendingKeyRef.current) {
        pendingKeyRef.current = generateUUID();
      }
      const idempotencyKey = pendingKeyRef.current;

      // El repositorio reintenta hasta 3 veces internamente con la misma
      // clave, así que el servidor siempre puede detectar el reintento.
      const result = await createOrder(
        cart.lines.map(({ product, qty }) => ({
          product_id: product.id,
          quantity: qty,
        })),
        method,
        idempotencyKey,
      );

      // El checkout terminó con éxito. Limpia la clave para que el próximo
      // checkout empiece de cero.
      pendingKeyRef.current = null;

      const newOrder: Order = {
        code: result.code,
        total: result.total_amount,
        count: cart.count,
        method,
        paymentStatus: result.payment_status,
        fulfillmentStatus: 'pending',
        createdAt: new Date().toISOString(),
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
    [],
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
    async (code: string, qrCode: string) => {
      await adminCompleteOrder(code, qrCode);
      await refresh();
    },
    [refresh],
  );

  return {
    orders,
    loading,
    error,
    refresh,
    checkout,
    confirmCashPayment,
    markCompleted,
    resetPendingCheckout,
  };
}