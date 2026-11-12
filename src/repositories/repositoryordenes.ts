/**
 * ─────────────────────────────────────────────────────────────────────────
 * Repositorio de pedidos
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Acceso a datos de las tablas orders y order_items, más las RPC
 *   asociadas al flujo de pedidos (creación, confirmación de pago y
 *   marcado de entrega).
 *
 * Es el repositorio más crítico del proyecto porque:
 *   - Crea pedidos en una sola transacción con precios vigentes.
 *   - Bloquea productos para evitar carreras de precio/disponibilidad.
 *   - Valida el código del QR al marcar la entrega como completada.
 *
 * Resiliencia:
 *   Todas las funciones usan withRetry, que aplica un timeout de 15
 *   segundos por intento (20 para createOrder) y reintenta hasta 3 veces
 *   con backoff exponencial ante errores de red o timeout. Los errores
 *   de negocio (validaciones del servidor) NO se reintentan, porque
 *   reintentar un error de validación es inútil.
 *
 * Capas que atraviesa:
 *   CheckoutScreen / OrdersScreen
 *     → useOrdersController
 *     → repositoryordenes
 *     → Supabase (SELECT o RPC)
 * ─────────────────────────────────────────────────────────────────────────
 */
import { Order } from '../models/pedido';
import { requireSupabase } from '../supabase/client';
import { withRetry } from '../supabase/async';

// Forma cruda que devuelve el embed de order_items desde Supabase.
interface OrderItemRow {
  product_id: string | null;
  product_name: string;
  unit_price: number;
  quantity: number;
  line_total: number | null;
}

// Forma cruda de una fila de orders con su embed de order_items.
interface OrderRow {
  id: string;
  code: string;
  customer_id: string;
  payment_method: string;
  payment_status: string;
  fulfillment_status: string;
  total_amount: number;
  paid_at: string | null;
  completed_at: string | null;
  created_at: string;
  order_items: OrderItemRow[];
}

/**
 * Transforma una fila plana de Supabase al modelo Order de la app.
 *
 * El campo count NO existe en la base; se deriva de la suma de cantidades
 * de los renglones. Así la UI puede mostrar "3 artículos" sin recalcularlo
 * en cada pantalla que renderice el pedido.
 *
 * Los casts (as Order['paymentStatus']) son seguros porque la base tiene
 * CHECK constraints que restringen esos campos a los mismos valores que
 * acepta el tipo TypeScript. Si algún día la base permite nuevos valores,
 * el compilador no lo detectará; por eso conviene regenerar los tipos
 * con supabase gen types cuando cambie el esquema.
 */
function mapOrderRow(row: OrderRow): Order {
  const items = (row.order_items ?? []).map((item) => ({
    productId: item.product_id ?? '',
    name: item.product_name,
    unitPrice: Number(item.unit_price),
    quantity: item.quantity,
  }));

  return {
    code: row.code,
    total: Number(row.total_amount),
    count: items.reduce((sum, item) => sum + item.quantity, 0),
    method: row.payment_method as Order['method'],
    paymentStatus: row.payment_status as Order['paymentStatus'],
    fulfillmentStatus: row.fulfillment_status as Order['fulfillmentStatus'],
    createdAt: row.created_at,
    items,
  };
}

/**
 * Carga todos los pedidos con sus renglones, del más reciente al más antiguo.
 *
 * Usa el embed de Supabase (order_items(...)) para resolver el JOIN en una
 * sola llamada HTTP en lugar de hacer N+1 queries (una por pedido).
 *
 * La política RLS orders_read_owner_or_admin decide qué filas ve cada
 * usuario:
 *   - Cliente → solo sus propios pedidos (customer_id = auth.uid()).
 *   - Admin   → todos los pedidos del sistema.
 * La misma query devuelve conjuntos distintos según el JWT, sin que el
 * código del cliente tenga que filtrar nada.
 *
 * Retry completo porque es una lectura idempotente.
 */
export async function listOrders(): Promise<Order[]> {
  return withRetry(
    async () => {
      const client = requireSupabase();
      const { data, error } = await client
        .from('orders')
        .select(
          'id, code, customer_id, payment_method, payment_status, fulfillment_status, total_amount, paid_at, completed_at, created_at, order_items(product_id, product_name, unit_price, quantity, line_total)',
        )
        .order('created_at', { ascending: false });

      if (error) throw error;
      return (data as OrderRow[]).map(mapOrderRow);
    },
    { label: 'cargar pedidos' },
  );
}

export interface CreateOrderResult {
  id: string;
  code: string;
  total_amount: number;
  payment_status: 'pending' | 'paid';
  replayed: boolean;
}

/**
 * Crea un pedido nuevo en una sola transacción atómica del lado del servidor.
 *
 * El cliente solo envía lo mínimo: la lista de {product_id, quantity}, el
 * método de pago y una clave de idempotencia. El servidor, dentro de la
 * RPC create_order, hace todo lo demás en una transacción:
 *
 *   1. Si la idempotencyKey ya existe para este cliente, devuelve el
 *      pedido existente con replayed: true. No inserta nada nuevo.
 *   2. Valida que los ítems tengan UUIDs válidos y cantidades entre 1 y 99.
 *   3. Bloquea los productos con FOR SHARE para evitar que un admin cambie
 *      el precio o la disponibilidad mientras se calcula el total.
 *   4. Verifica que todos los productos existan y estén disponibles.
 *   5. Calcula el total con los precios vigentes en la base, NO con los
 *      precios que el cliente creía conocer.
 *   6. Determina payment_status:
 *        - Tarjeta → 'paid' (simulado, ver nota abajo).
 *        - Efectivo → 'pending' hasta que el admin confirme en caja.
 *   7. Inserta orders y order_items.
 *   8. Devuelve id, code, total_amount, payment_status y replayed.
 *
 * Por qué el cálculo del total se hace en el servidor:
 *   Si lo hiciera el cliente, un usuario podría manipular el precio en el
 *   request y pagar menos. Al calcularlo con los precios de la base dentro
 *   de la transacción, el monto siempre es el correcto y el cliente no
 *   tiene forma de falsearlo.
 *
 * Pago con tarjeta:
 *   Es simulado por diseño del proyecto. El servidor marca la orden como
 *   'paid' con una referencia ficticia (SIMULATED-...) para que el flujo
 *   pueda demostrarse de extremo a extremo sin integración con pasarelas
 *   reales. En producción, la orden quedaría en 'pending' hasta que un
 *   webhook desde el proveedor de pagos invoque confirm_card_order_payment
 *   con service_role.
 *
 * Idempotencia:
 *   El cliente envía una idempotencyKey generada con generateUUID(). El
 *   servidor, si ya existe un pedido con esa clave para este cliente,
 *   devuelve el pedido existente con replayed: true en lugar de crear uno
 *   nuevo. Eso garantiza que un reintento tras una pérdida de red (ya sea
 *   automático por withRetry o manual por el usuario) no duplique el pedido.
 *
 * Retry: completo (3 intentos, timeout 20 segundos) porque la clave de
 * idempotencia hace que los reintentos sean seguros.
 */
export async function createOrder(
  items: { product_id: string; quantity: number }[],
  paymentMethod: Order['method'],
  idempotencyKey: string,
): Promise<CreateOrderResult> {
  return withRetry(
    async () => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('create_order', {
        p_items: items,
        p_payment_method: paymentMethod,
        p_idempotency_key: idempotencyKey,
      });
      if (error) throw error;

      const result = data as {
        id: string;
        code: string;
        total_amount: number;
        payment_status: 'pending' | 'paid';
        replayed: boolean;
      };
      return {
        id: result.id,
        code: result.code,
        total_amount: Number(result.total_amount),
        payment_status: result.payment_status,
        replayed: Boolean(result.replayed),
      };
    },
    { label: 'crear pedido', timeoutMs: 20000, attempts: 3 },
  );
}

/**
 * Confirma el pago en efectivo de un pedido. Solo administradores.
 *
 * La RPC admin_confirm_cash_payment hace tres comprobaciones antes de
 * actualizar:
 *   - is_admin() → solo el admin puede confirmar cobros.
 *   - payment_method = 'efectivo' → no se puede "confirmar" un cobro de
 *     tarjeta por esta vía.
 *   - payment_status = 'pending' → si ya estaba pagado, devuelve el
 *     estado actual sin cambiar nada (idempotente).
 *
 * Esa idempotencia importa: si el admin pulsa dos veces por error o
 * withRetry reintenta la llamada, el servidor no "reabre" el pedido ni
 * duplica la fecha de pago. El estado final es el mismo que si se hubiera
 * llamado una sola vez.
 *
 * Retry completo porque es idempotente en el servidor.
 */
export async function adminConfirmCashPayment(code: string): Promise<void> {
  return withRetry(
    async () => {
      const client = requireSupabase();
      const { error } = await client.rpc('admin_confirm_cash_payment', {
        p_order_code: code,
      });
      if (error) throw error;
    },
    { label: 'confirmar pago' },
  );
}

/**
 * Marca un pedido como entregado. Solo administradores.
 *
 * Exige dos parámetros:
 *   - p_order_code: el código del pedido seleccionado en OrdersScreen.
 *   - p_qr_code:    el código que el cliente muestra en su QR y que el
 *                   admin ingresa a mano o escanea con la cámara.
 *
 * La RPC admin_complete_order valida en el servidor que ambos códigos
 * coincidan, que el pedido esté pagado y que no esté cancelado ni
 * completado. Esa validación redundante es intencional: aunque alguien
 * evada la verificación en el cliente (por ejemplo, modificando el estado
 * local), la base rechaza la operación con un error claro.
 *
 * Es idempotente: si el pedido ya estaba completado, devuelve el estado
 * actual sin cambiar nada. Eso permite reintentos seguros.
 *
 * Retry completo porque es idempotente en el servidor.
 */
export async function adminCompleteOrder(
  code: string,
  qrCode: string,
): Promise<void> {
  return withRetry(
    async () => {
      const client = requireSupabase();
      const { error } = await client.rpc('admin_complete_order', {
        p_order_code: code,
        p_qr_code: qrCode,
      });
      if (error) throw error;
    },
    { label: 'completar pedido' },
  );
}