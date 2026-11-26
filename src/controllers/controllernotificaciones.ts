/**
 * ─────────────────────────────────────────────────────────────────────────
 * Controller de notificaciones de pedidos (notificaciones locales)
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   - Avisar al cliente cuando a su apartado le queda poco tiempo.
 *   - Cuando un apartado pagado con tarjeta expira, preguntarle si lo
 *     extiende o lo cancela (notificación con botones, o un aviso dentro de
 *     la app si la tiene abierta).
 *   - Avisarle cuando se cancela solo, con la devolución simulada.
 *
 * Cómo funciona:
 *   Son notificaciones LOCALES: el propio teléfono las programa para la
 *   hora que calculó el servidor. No usan Firebase ni un servidor de push, y
 *   funcionan en Expo Go. Cada vez que cambia la lista de pedidos (crear,
 *   extender, cancelar), se reprograman.
 *
 *   El servidor (tarea de Cron) es quien realmente expira y cancela; la
 *   notificación solo avisa. Si el teléfono está apagado, el pedido se
 *   procesa igual.
 * ─────────────────────────────────────────────────────────────────────────
 */
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { Order, OrderSettings } from '../models/pedido';

// Prefijo de los identificadores para reconocer nuestras notificaciones.
const ID_PREFIX = 'panencel:';
// Categoría con los botones "Extender" y "Cancelar".
const DECIDE_CATEGORY = 'panencel-pedido-expirado';
// Canal de Android (obligatorio para mostrar notificaciones).
const CHANNEL_ID = 'pedidos';

export const ACTION_EXTEND = 'extender';
export const ACTION_CANCEL = 'cancelar';

// Las notificaciones locales solo existen en Android e iOS (no en web).
const SUPPORTED = Platform.OS === 'android' || Platform.OS === 'ios';

/** Estado del permiso de notificaciones, para avisar en pantalla si falta. */
export type NotificationPermission = 'granted' | 'denied' | 'unknown' | 'unsupported';

/** Muestra en la consola de desarrollo por qué falló algo de notificaciones. */
function logProblem(step: string, cause: unknown) {
  if (__DEV__) console.warn(`[notificaciones] ${step}:`, cause);
}

// Con la app abierta, las notificaciones también se muestran como banner,
// excepto la de "expiró, decide": esa se muestra como aviso dentro de la app.
if (SUPPORTED) {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const isDecision = notification.request.content.data?.kind === 'decidir';
      return {
        shouldShowBanner: !isDecision,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      };
    },
  });
}

interface PlannedNotification {
  id: string;
  at: number;
  title: string;
  body: string;
  code: string;
  kind: 'aviso' | 'decidir' | 'cancelado';
}

const money = (n: number) => `$${n.toFixed(2)}`;

/** Hora local corta, por ejemplo "2:35 p. m.". */
const timeText = (ms: number) =>
  new Date(ms).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });

/** "45 segundos" o "30 minutos", para los textos de las notificaciones. */
function durationText(seconds: number): string {
  if (seconds < 120) return `${seconds} segundos`;
  return `${Math.round(seconds / 60)} minutos`;
}

/**
 * Cuántos segundos antes de vencer se manda el aviso de "queda poco
 * tiempo": un tercio del periodo, entre 15 segundos y 30 minutos.
 * Demo: 60 s antes (de 180 s) o 20 s antes (de una extensión de 60 s).
 */
export function warningSeconds(order: Order, settings: OrderSettings): number {
  const period = order.extensionsUsed > 0 ? settings.extensionSeconds : settings.holdSeconds;
  return Math.max(15, Math.min(1800, Math.round(period / 3)));
}

/**
 * Hasta cuándo puede responder el cliente a un pedido con tarjeta expirado.
 * Usa el plazo del servidor; si aún no lo marca, lo calcula desde la hora
 * de expiración (es la misma cuenta que hace el servidor).
 */
export function decisionDeadlineOf(order: Order, settings: OrderSettings): number | null {
  if (order.decisionDeadline) return new Date(order.decisionDeadline).getTime();
  if (!order.expiresAt) return null;
  return new Date(order.expiresAt).getTime() + settings.decisionSeconds * 1000;
}

/**
 * Indica si un pedido con tarjeta está esperando que el cliente decida
 * (extender o cancelar). No espera a que el servidor lo marque como
 * expirado: basta con que haya pasado la hora límite.
 */
export function isAwaitingDecision(order: Order, settings: OrderSettings, now: number): boolean {
  if (order.method !== 'tarjeta' || !order.expiresAt) return false;
  if (order.extensionsUsed >= settings.maxExtensions) return false;
  const expired =
    order.fulfillmentStatus === 'expired' ||
    (order.fulfillmentStatus === 'pending' && new Date(order.expiresAt).getTime() <= now);
  const deadline = decisionDeadlineOf(order, settings);
  return expired && deadline !== null && deadline > now;
}

/**
 * Calcula qué notificaciones debe tener programadas el teléfono según el
 * estado actual de los pedidos del cliente.
 */
export function planNotifications(orders: Order[], settings: OrderSettings): PlannedNotification[] {
  const plan: PlannedNotification[] = [];
  const decisionMs = settings.decisionSeconds * 1000;

  for (const order of orders) {
    if (!order.expiresAt) continue;
    const expiresAt = new Date(order.expiresAt).getTime();
    const step = order.extensionsUsed;
    const isCard = order.method === 'tarjeta';

    if (order.fulfillmentStatus === 'pending') {
      // Aviso de "queda poco tiempo" (tarjeta y efectivo).
      const warn = warningSeconds(order, settings);
      plan.push({
        id: `${ID_PREFIX}${order.code}:aviso:${step}`,
        at: expiresAt - warn * 1000,
        title: 'Tu apartado vence pronto',
        body: isCard
          ? `Pedido ${order.code}: te quedan ${durationText(warn)} (vence a las ${timeText(expiresAt)}). Si no llegas, podrás extenderlo.`
          : `Pedido ${order.code}: te quedan ${durationText(warn)} (vence a las ${timeText(expiresAt)}). Si llegas después, el encargado decidirá si puede entregártelo.`,
        code: order.code,
        kind: 'aviso',
      });
    }

    if (!isCard) continue;

    if (order.fulfillmentStatus === 'pending') {
      if (step < settings.maxExtensions) {
        // Al expirar: preguntar si extiende o cancela.
        plan.push({
          id: `${ID_PREFIX}${order.code}:decidir:${step}`,
          at: expiresAt,
          title: 'Tu apartado expiró',
          body: `Pedido ${order.code}: tienes ${durationText(settings.decisionSeconds)} para extenderlo ${durationText(settings.extensionSeconds)} más o cancelarlo.`,
          code: order.code,
          kind: 'decidir',
        });
        // Si no responde a tiempo: avisar que se canceló y se devolvió.
        plan.push({
          id: `${ID_PREFIX}${order.code}:sin-respuesta:${step}`,
          at: expiresAt + decisionMs,
          title: 'Pedido cancelado',
          body: `No respondiste a tiempo. Cancelamos ${order.code} y te devolvimos ${money(order.total)} (simulado).`,
          code: order.code,
          kind: 'cancelado',
        });
      } else {
        // Ya no quedan extensiones: al expirar se cancela directo.
        plan.push({
          id: `${ID_PREFIX}${order.code}:final`,
          at: expiresAt,
          title: 'Pedido cancelado',
          body: `Tu pedido ${order.code} expiró de nuevo y se canceló. Te devolvimos ${money(order.total)} (simulado).`,
          code: order.code,
          kind: 'cancelado',
        });
      }
    } else if (order.fulfillmentStatus === 'expired' && order.decisionDeadline) {
      // Ya expiró y está esperando respuesta: solo queda el aviso final.
      plan.push({
        id: `${ID_PREFIX}${order.code}:sin-respuesta:${step}`,
        at: new Date(order.decisionDeadline).getTime(),
        title: 'Pedido cancelado',
        body: `No respondiste a tiempo. Cancelamos ${order.code} y te devolvimos ${money(order.total)} (simulado).`,
        code: order.code,
        kind: 'cancelado',
      });
    }
  }

  // Solo se programan las que aún no llegan.
  const now = Date.now() + 1000;
  return plan.filter((item) => Number.isFinite(item.at) && item.at > now);
}

/** Borra todas las notificaciones programadas por la app. */
async function cancelAllOurs(): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((item) => item.identifier.startsWith(ID_PREFIX))
      .map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)),
  );
}

/**
 * Prepara el canal de Android, los botones de la notificación y el permiso.
 * Cada paso se intenta por separado: si los botones fallan (por ejemplo en
 * Expo Go), las notificaciones se siguen programando sin ellos.
 */
async function prepareNotifications(): Promise<NotificationPermission> {
  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'Pedidos',
        // El lint no ve este enum (se reexporta con `export *`), pero sí existe.
        // eslint-disable-next-line import/namespace
        importance: Notifications.AndroidImportance.HIGH,
      });
    } catch (cause) {
      logProblem('no se pudo crear el canal de Android', cause);
    }
  }
  try {
    await Notifications.setNotificationCategoryAsync(DECIDE_CATEGORY, [
      { identifier: ACTION_EXTEND, buttonTitle: 'Extender', options: { opensAppToForeground: true } },
      {
        identifier: ACTION_CANCEL,
        buttonTitle: 'Cancelar pedido',
        options: { opensAppToForeground: true, isDestructive: true },
      },
    ]);
  } catch (cause) {
    logProblem('no se pudieron registrar los botones de la notificación', cause);
  }
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return 'granted';
    const asked = await Notifications.requestPermissionsAsync();
    return asked.granted ? 'granted' : 'denied';
  } catch (cause) {
    logProblem('no se pudo pedir el permiso', cause);
    return 'unknown';
  }
}

interface Options {
  /** Solo se activa para clientes con sesión. */
  enabled: boolean;
  orders: Order[];
  settings: OrderSettings;
  /** El cliente tocó "Extender" en la notificación. */
  onExtend: (code: string) => void;
  /** El cliente tocó "Cancelar pedido" en la notificación. */
  onCancel: (code: string) => void;
  /** El cliente tocó la notificación (sin botón): abrir "Mis pedidos". */
  onOpen: () => void;
  /**
   * Un pedido con tarjeta expiró mientras la app está abierta: mostrar un
   * aviso para extender o cancelar (en lugar de la notificación).
   */
  onDecisionNeeded: (order: Order) => void;
}

/**
 * Mantiene programadas las notificaciones de los pedidos del cliente,
 * responde a sus botones y avisa dentro de la app cuando un pedido expira
 * con la app abierta. Devuelve el estado del permiso de notificaciones.
 */
export function useOrderNotifications({
  enabled,
  orders,
  settings,
  onExtend,
  onCancel,
  onOpen,
  onDecisionNeeded,
}: Options): NotificationPermission {
  // En web no hay notificaciones: el hook no hace nada.
  const active = enabled && SUPPORTED;
  const [permission, setPermission] = useState<NotificationPermission>(
    SUPPORTED ? 'unknown' : 'unsupported',
  );
  const readyRef = useRef<Promise<NotificationPermission> | null>(null);
  const handledRef = useRef<string | null>(null);
  // Pedidos por los que ya se preguntó dentro de la app (código + extensión).
  const promptedRef = useRef<Set<string>>(new Set());
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  // Los callbacks más recientes, para no volver a suscribirse en cada render.
  const handlersRef = useRef({ onExtend, onCancel, onOpen, onDecisionNeeded });
  useEffect(() => {
    handlersRef.current = { onExtend, onCancel, onOpen, onDecisionNeeded };
  }, [onExtend, onCancel, onOpen, onDecisionNeeded]);

  // Sabe si la app está en primer plano (para el aviso dentro de la app).
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setAppActive(state === 'active'),
    );
    return () => subscription.remove();
  }, []);

  // Pide permiso una sola vez cuando el cliente inicia sesión.
  useEffect(() => {
    if (!active) {
      readyRef.current = null;
      promptedRef.current.clear();
      // Al cerrar sesión se borran los avisos pendientes de ese usuario.
      if (SUPPORTED) void cancelAllOurs().catch((cause) => logProblem('no se pudieron borrar', cause));
      return;
    }
    const ready = prepareNotifications();
    readyRef.current = ready;
    void ready.then(setPermission);
  }, [active]);

  // Reprograma las notificaciones cada vez que cambian los pedidos.
  useEffect(() => {
    if (!active) return;
    let running = true;
    void (async () => {
      const granted = (await (readyRef.current ?? Promise.resolve('unknown'))) === 'granted';
      if (!running || !granted) return;
      const plan = planNotifications(orders, settings);
      const wanted = new Set(plan.map((item) => item.id));
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      const existing = new Set(scheduled.map((item) => item.identifier));

      // Quita las que ya no aplican (por ejemplo, tras extender o cancelar).
      await Promise.all(
        scheduled
          .filter((item) => item.identifier.startsWith(ID_PREFIX) && !wanted.has(item.identifier))
          .map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)),
      );
      // Programa las nuevas. Si una falla, se sigue con las demás.
      for (const item of plan) {
        if (!running) return;
        if (existing.has(item.id)) continue;
        try {
          await Notifications.scheduleNotificationAsync({
            identifier: item.id,
            content: {
              title: item.title,
              body: item.body,
              data: { code: item.code, kind: item.kind },
              categoryIdentifier: item.kind === 'decidir' ? DECIDE_CATEGORY : undefined,
            },
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: item.at,
              channelId: CHANNEL_ID,
            },
          });
        } catch (cause) {
          logProblem(`no se pudo programar ${item.id}`, cause);
        }
      }
    })().catch((cause) => logProblem('no se pudieron reprogramar', cause));
    return () => {
      running = false;
    };
  }, [active, orders, settings]);

  // Aviso dentro de la app: si un pedido con tarjeta expira (o ya expiró)
  // mientras la app está abierta, pregunta una vez por cada vencimiento.
  useEffect(() => {
    if (!active || !appActive) return;
    const check = () => {
      const now = Date.now();
      const due = orders.find(
        (order) =>
          isAwaitingDecision(order, settings, now) &&
          !promptedRef.current.has(`${order.code}:${order.extensionsUsed}`),
      );
      if (due) {
        promptedRef.current.add(`${due.code}:${due.extensionsUsed}`);
        handlersRef.current.onDecisionNeeded(due);
      }
    };
    check();
    // Programa la siguiente revisión para el próximo vencimiento.
    const now = Date.now();
    const next = orders
      .filter(
        (order) =>
          order.method === 'tarjeta' &&
          order.fulfillmentStatus === 'pending' &&
          !!order.expiresAt &&
          order.extensionsUsed < settings.maxExtensions,
      )
      .map((order) => new Date(order.expiresAt as string).getTime())
      .filter((time) => time > now);
    if (next.length === 0) return;
    const wait = Math.min(...next) - now + 500;
    if (wait > 24 * 60 * 60 * 1000) return;
    const timer = setTimeout(check, wait);
    return () => clearTimeout(timer);
  }, [active, appActive, orders, settings]);

  // Responde a los toques: botón Extender, botón Cancelar o abrir la app.
  useEffect(() => {
    if (!active) return;
    const handle = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      // Evita procesar dos veces la misma respuesta.
      const key = `${response.notification.request.identifier}:${response.actionIdentifier}`;
      if (handledRef.current === key) return;
      handledRef.current = key;
      // Ya atendida: se borra para que no se repita al volver a abrir la app.
      void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);

      const code = response.notification.request.content.data?.code;
      if (typeof code !== 'string' || !response.notification.request.identifier.startsWith(ID_PREFIX)) {
        return;
      }
      if (response.actionIdentifier === ACTION_EXTEND) handlersRef.current.onExtend(code);
      else if (response.actionIdentifier === ACTION_CANCEL) handlersRef.current.onCancel(code);
      else handlersRef.current.onOpen();
    };

    // Si la app se abrió desde una notificación, se atiende esa respuesta.
    void Notifications.getLastNotificationResponseAsync().then(handle).catch(() => undefined);
    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    return () => subscription.remove();
  }, [active]);

  return permission;
}
