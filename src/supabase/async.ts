/**
 * ─────────────────────────────────────────────────────────────────────────
 * Utilidades asíncronas de resiliencia
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Proveer las primitivas que usan todos los repositories para que las
 *   llamadas de red no dejen la UI colgada y se reintenten ante fallos
 *   transitorios. Son funciones puras de JavaScript, sin dependencias de
 *   React ni de Supabase.
 *
 * Piezas que expone:
 *   - TimeoutError:      error tipado para distinguir timeouts de otros fallos.
 *   - sleep:             pausa entre reintentos.
 *   - withTimeout:       envuelve una promesa con un techo de tiempo.
 *   - withRetry:         reintenta con backoff exponencial solo los errores
 *                        transitorios (red, timeout). Errores de negocio o
 *                        de autenticación no se reintentan.
 *   - generateUUID:      UUID v4 para claves de idempotencia.
 *
 * Por qué vive en supabase/:
 *   Estas utilidades existen precisamente porque hablamos con Supabase por
 *   HTTP. Están al mismo nivel que client.ts (la conexión) y database.types
 *   (el contrato): son infraestructura de comunicación.
 * ─────────────────────────────────────────────────────────────────────────
 */

/**
 * Error tipado que representa un timeout de red.
 *
 * Se distingue de un Error genérico porque withRetry y classifyError lo
 * detectan con instanceof para tratarlo como "reintentable" y mostrar un
 * mensaje específico al usuario ("La conexión está tardando demasiado")
 * en lugar del genérico "no hay conexión".
 *
 * El campo `name` se asigna explícitamente para que el error aparezca
 * correctamente en logs y stack traces con su nombre en lugar del genérico
 * "Error".
 */
export class TimeoutError extends Error {
  constructor(label: string) {
    super(`Tiempo de espera agotado en ${label}.`);
    this.name = 'TimeoutError';
  }
}

/**
 * Pausa la ejecución durante `ms` milisegundos.
 *
 * Se usa entre reintentos de withRetry para dar tiempo a que la red se
 * recupere antes del siguiente intento. Sin esta pausa, los reintentos
 * golpearían al servidor casi instantáneamente y probablemente fallarían
 * todos, ya que la causa raíz (red caída) no habría tenido tiempo de
 * resolverse.
 *
 * Retorna una Promise<void> que se resuelve cuando termina el timer.
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Envuelve una promesa con un techo de tiempo.
 *
 * Corre en paralelo `promise` (la operación real) y un timer que rechaza
 * con TimeoutError tras `ms` milisegundos. Lo que termine primero gana la
 * carrera y define el resultado de la promesa devuelta.
 *
 * Si la operación real gana, se retorna su valor normalmente. Si el timer
 * gana, se rechaza con TimeoutError, lo cual withRetry interpreta como
 * "reintentar". La promesa original sigue viva en segundo plano hasta que
 * termine por su cuenta, pero su resultado se ignora.
 *
 * El parámetro `label` se usa en el mensaje del TimeoutError para que el
 * usuario sepa qué operación se colgó ("crear pedido", "cargar productos",
 * etc.), en lugar de un mensaje genérico.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  // Se guarda el timer para cancelarlo cuando la operación termina y no
  // dejar temporizadores vivos en memoria.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new TimeoutError(label)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Indica si un error es un corte de red o un timeout (y por lo tanto vale
 * la pena reintentar). Revisa el mensaje porque fetch y Supabase no usan
 * un código fijo para estos casos.
 */
export function isNetworkError(error: unknown): boolean {
  if (error instanceof TimeoutError) return true;
  const raw =
    error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
      ? ((error as { message: string }).message)
      : typeof error === 'string'
        ? error
        : '';
  const lower = raw.toLowerCase();
  return (
    lower.includes('network request failed') ||
    lower.includes('network error') ||
    lower.includes('networkerror') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetcherror') ||
    lower.includes('no internet') ||
    lower.includes('internet connection') ||
    lower.includes('offline') ||
    lower.includes('timed out') ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound')
  );
}

/**
 * Opciones de configuración para withRetry.
 *
 * Todos los campos son opcionales, así que el uso mínimo es `withRetry(fn)`
 * y aplica los valores por defecto (3 intentos, 15s por intento, mensaje
 * "operación", retry solo en red/timeout).
 *
 *   - attempts:     cuántos intentos totales hacer. attempts: 1 desactiva
 *                   el retry efectivamente (útil para creates no idempotentes).
 *   - timeoutMs:    techo de tiempo por intento individual.
 *   - label:        nombre de la operación para los mensajes de error.
 *   - shouldRetry:  función opcional para sobreescribir la heurística
 *                   por defecto de "qué errores son reintentables". Por
 *                   ejemplo, si algún día quieres reintentar también
 *                   errores 503 del servidor, lo pasas aquí.
 */
export interface RetryOptions {
  attempts?: number;
  timeoutMs?: number;
  label?: string;
  shouldRetry?: (error: unknown) => boolean;
}

/**
 * Ejecuta una función asíncrona con timeout por intento y reintentos
 * automáticos ante fallos transitorios.
 *
 * Comportamiento en cada iteración:
 *   1. Ejecuta `fn()` envuelta en withTimeout con `timeoutMs`.
 *   2. Si resuelve, retorna el valor inmediatamente (caso feliz).
 *   3. Si rechaza, se clasifica el error:
 *      - Si es TimeoutError o un error de red/fetch/connection → retryable.
 *      - Si es error de negocio (validación, constraint, auth) → no
 *        reintentar y lanzar de inmediato. Reintentar un error de
 *        validación es inútil porque el segundo intento fallará igual.
 *   4. Si es el último intento, se lanza el error aunque sea retryable.
 *   5. Si no es el último y es retryable, se duerme 400ms × 2^attempt
 *      antes de reintentar (400ms, 800ms, 1600ms con 3 intentos).
 *
 * Por qué backoff exponencial:
 *   Si la red está caída, reintentar inmediatamente satura al servidor con
 *   requests que también fallarán. Con backoff creciente, el primer
 *   reintento es rápido (por si fue un microcorte) y los siguientes esperan
 *   más, dando tiempo a que la red se estabilice.
 *
 * Por qué no reintentar errores de negocio:
 *   Un error tipo "ese username ya está en uso" o "el precio es inválido"
 *   no cambia entre intentos. Reintentarlo solo alarga la espera del
 *   usuario y consume quota del servidor sin ninguna probabilidad de éxito.
 *
 * El `shouldRetry` personalizado permite al llamador cambiar esa heurística
 * si en algún momento necesita un comportamiento distinto (por ejemplo,
 * reintentar errores 503 de mantenimiento del servidor).
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const {
    attempts = 3,
    timeoutMs = 15000,
    label = 'operación',
    shouldRetry,
  } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await withTimeout(fn(), timeoutMs, label);
    } catch (error) {
      lastError = error;
      const isLast = attempt === attempts - 1;
      const retryable = shouldRetry ? shouldRetry(error) : isNetworkError(error);

      if (isLast || !retryable) throw error;

      await sleep(400 * 2 ** attempt);
    }
  }

  throw lastError;
}

/**
 * Genera un UUID v4 para usar como clave de idempotencia.
 *
 * Usa crypto.randomUUID() si está disponible (entornos modernos: React
 * Native con Hermes reciente, navegadores con Web Crypto API). Si no,
 * cae a una implementación manual que construye el UUID con Math.random()
 * siguiendo el formato estándar v4 (versión 4 en el bit correspondiente,
 * variante RFC 4122 en el bloque y).
 *
 * La clave se usa en controllerorden.checkout para que el servidor pueda
 * detectar reintentos del mismo intento y no cree pedidos duplicados si
 * la respuesta se pierde por un corte de red.
 *
 * No se usa para identificadores de entidades (esos los asigna la base
 * con gen_random_uuid()); solo para claves de idempotencia generadas en
 * el cliente, que no necesitan ser criptográficamente impredecibles.
 */
export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}