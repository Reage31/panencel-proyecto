/**
 * ─────────────────────────────────────────────────────────────────────────
 * Clasificación de errores para mensajes accionables
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Convertir cualquier error lanzado en una llamada de red en un objeto
 *   ClassifiedError con tres cosas: qué tan grave es (kind), qué mensaje
 *   mostrar al usuario (message) y si vale la pena reintentar (retryable).
 *
 * Por qué existe esta capa:
 *   Sin ella, un error de fetch se ve en la UI como
 *   "TypeError: Failed to fetch", que no dice nada al usuario. Con ella,
 *   el mismo error se muestra como "No hay conexión a internet. Verifica
 *   tu red e inténtalo de nuevo.", que sí es accionable.
 *
 *   Además, los errores de negocio del servidor (por ejemplo "ese nombre
 *   de usuario ya está en uso") deben propagarse tal cual, porque ya son
 *   accionables. classifyError los deja pasar sin cambios.
 *
 * Capas que la usan:
 *   Todos los controllers llaman classifyError(cause).message en su catch
 *   para poblar el estado de error que la pantalla renderiza. App.tsx
 *   también la usa en los Alert.alert de acciones de escritura.
 * ─────────────────────────────────────────────────────────────────────────
 */
import { TimeoutError } from './async';

/**
 * Categorías posibles de error.
 *
 *   - network:  sin conexión, DNS caído, servidor inalcanzable.
 *   - timeout:  la operación tardó más que el techo configurado.
 *   - auth:     JWT expirado o inválido, sesión no recuperable.
 *   - business: error de validación o constraint del servidor (mensaje ya
 *               es accionable, se propaga tal cual).
 *   - unknown:  catch-all para casos que no encajan en ninguna categoría.
 */
export type ErrorKind =
  | 'network'
  | 'timeout'
  | 'auth'
  | 'business'
  | 'unknown';

/**
 * Resultado de clasificar un error.
 *
 *   - kind:      la categoría asignada (para lógica condicional en la UI
 *                si algún día se necesita, por ejemplo mostrar un ícono
 *                diferente según el tipo de error).
 *   - message:   texto listo para mostrar al usuario, ya en español y en
 *                lenguaje accionable.
 *   - retryable: si el error podría resolverse reintentando. La UI puede
 *                usar esto para decidir si mostrar el botón "Reintentar"
 *                o solo un "Aceptar".
 *   - original:  referencia al error original, útil para logs y debugging.
 */
export interface ClassifiedError {
  kind: ErrorKind;
  message: string;
  retryable: boolean;
  original: unknown;
}

/**
 * Clasifica cualquier error en un ClassifiedError con mensaje accionable.
 *
 * Orden de verificación:
 *   1. TimeoutError → kind: 'timeout', retryable: true.
 *      Se comprueba primero porque es el caso más específico y hereda
 *      de Error, así que si no se comprobara primero caería en otra rama.
 *
 *   2. Error con mensaje que sugiere problema de red → kind: 'network',
 *      retryable: true. La heurística busca palabras como "network",
 *      "failed to fetch", "connection", "offline" en el mensaje. Cubre
 *      los errores típicos de fetch de React Native y de Node/Web.
 *
 *   3. Error con mensaje que sugiere problema de autenticación →
 *      kind: 'auth', retryable: false. Busca "jwt", "unauthorized",
 *      "session", "invalid claim". Estos errores requieren que el usuario
 *      vuelva a iniciar sesión, no se resuelven reintentando.
 *
 *   4. Cualquier otro Error → kind: 'business', retryable: false, con el
 *      mensaje del servidor tal cual. Aquí caen las validaciones (username
 *      duplicado, precio negativo, cantidad fuera de rango) y los errores
 *      de constraint de la base. Como el servidor los escribe en español
 *      y son accionables, se propagan sin modificar.
 *
 *   5. Cualquier cosa que no sea Error (null, undefined, string suelto,
 *      objeto raro) → kind: 'unknown', retryable: false, mensaje genérico.
 *      Esto no debería ocurrir en la práctica, pero es defensa en
 *      profundidad para que la UI nunca reciba algo que no sepa mostrar.
 *
 * El campo `retryable` de los timeouts y errores de red está en true, pero
 * en la práctica withRetry ya hace los reintentos automáticos. El campo
 * queda disponible por si la UI quiere mostrar el botón "Reintentar" solo
 * cuando tiene sentido hacerlo manualmente.
 */
export function classifyError(error: unknown): ClassifiedError {
  if (error instanceof TimeoutError) {
    return {
      kind: 'timeout',
      message:
        'La conexión está tardando demasiado. Revisa tu internet e inténtalo de nuevo.',
      retryable: true,
      original: error,
    };
  }

  if (error instanceof Error) {
    const lower = error.message.toLowerCase();

    if (
      lower.includes('network') ||
      lower.includes('failed to fetch') ||
      lower.includes('no internet') ||
      lower.includes('connection') ||
      lower.includes('offline') ||
      lower.includes('timeout')
    ) {
      return {
        kind: 'network',
        message:
          'No hay conexión a internet. Verifica tu red e inténtalo de nuevo.',
        retryable: true,
        original: error,
      };
    }

    if (
      lower.includes('jwt') ||
      lower.includes('unauthorized') ||
      lower.includes('session') ||
      lower.includes('invalid claim')
    ) {
      return {
        kind: 'auth',
        message: 'Tu sesión expiró. Vuelve a iniciar sesión.',
        retryable: false,
        original: error,
      };
    }

    return {
      kind: 'business',
      message: error.message,
      retryable: false,
      original: error,
    };
  }

  return {
    kind: 'unknown',
    message: 'Ocurrió un error inesperado. Inténtalo de nuevo.',
    retryable: false,
    original: error,
  };
}