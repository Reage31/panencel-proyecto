import { OrderItem } from './detalle-pedido';

export type PaymentMethod = 'efectivo' | 'tarjeta';
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';
export type FulfillmentStatus =
  | 'pending' // apartado vigente
  | 'preparing'
  | 'ready'
  | 'completed'
  | 'cancelled'
  | 'expired'; // pasó su hora límite

/** Por qué se canceló un pedido. */
export type CancelReason = 'cliente' | 'admin' | 'sin_respuesta' | 'expiracion';

export interface Order {
  code: string;
  total: number;
  count: number;
  method: PaymentMethod;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  createdAt: string;
  items: OrderItem[];
  /** Hasta cuándo es válido el apartado (null en pedidos anteriores a la migración). */
  expiresAt: string | null;
  /** Cuántas veces se extendió (solo tarjeta). */
  extensionsUsed: number;
  /** Hasta cuándo puede responder el cliente tras expirar (solo tarjeta). */
  decisionDeadline: string | null;
  cancelReason: CancelReason | null;
}

/** Tiempos del apartado. Vienen del servidor (función order_settings). */
export interface OrderSettings {
  holdSeconds: number;
  extensionSeconds: number;
  decisionSeconds: number;
  maxExtensions: number;
}
