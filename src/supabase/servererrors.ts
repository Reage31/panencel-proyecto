/**
 * ─────────────────────────────────────────────────────────────────────────
 * Errores del servidor: clasificación para mensajes accionables
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Pareja de localerrors.ts: este archivo traduce los errores que llegan
 * del servidor o de la red (después de enviar); localerrors.ts revisa los
 * datos del formulario antes de enviarlos.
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
import { isNetworkError, TimeoutError } from './async';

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
 * Mensajes del servidor que vienen de nuestras funciones PL/pgSQL
 * (RAISE EXCEPTION) ya están en español; estos códigos los identifican
 * para mostrarlos tal cual.
 */
const SPANISH_SERVER_CODES = new Set(['22023', 'P0001', 'P0002']);

/**
 * Traducciones de mensajes en inglés de Supabase Auth (login, registro,
 * contraseña). Se busca si el mensaje contiene el texto de la izquierda.
 */
const AUTH_TRANSLATIONS: [string, string][] = [
  ['invalid login credentials', 'Correo, usuario o contraseña incorrectos.'],
  ['email not confirmed', 'Debes confirmar tu correo antes de iniciar sesión. Revisa tu bandeja de entrada.'],
  ['user already registered', 'Ya existe una cuenta con ese correo.'],
  ['already been registered', 'Ya existe una cuenta con ese correo.'],
  ['password should be at least', 'La contraseña es demasiado corta.'],
  ['new password should be different', 'La nueva contraseña debe ser distinta a la actual.'],
  ['weak password', 'La contraseña es demasiado débil. Usa letras y números.'],
  ['invalid format', 'El correo no tiene un formato válido.'],
  ['unable to validate email', 'El correo no tiene un formato válido.'],
  ['email address', 'El correo no es válido o no se puede usar.'],
  ['rate limit', 'Hiciste demasiados intentos. Espera unos minutos e inténtalo de nuevo.'],
  ['for security purposes', 'Por seguridad, espera unos segundos antes de volver a intentarlo.'],
  ['signups not allowed', 'El registro de cuentas está desactivado por ahora.'],
  ['user not found', 'No encontramos una cuenta con esos datos.'],
  // Supabase Storage (fotos de productos)
  ['exceeded the maximum allowed size', 'La foto pesa demasiado (máximo 2 MB).'],
  ['payload too large', 'La foto pesa demasiado (máximo 2 MB).'],
  ['mime type', 'Ese tipo de imagen no se permite. Usa JPG, PNG o WebP.'],
  ['bucket not found', 'No existe el espacio para fotos "productos" en Supabase. Ejecuta el SQL de imágenes.'],
  ['row-level security', 'No tienes permiso para subir o borrar fotos.'],
];

/**
 * Lee el código y el mensaje de cualquier error (Error, PostgrestError,
 * AuthError u objeto suelto). Devuelve textos vacíos si no hay.
 */
function readError(error: unknown): { code: string; message: string } {
  if (error && typeof error === 'object') {
    const raw = error as { code?: unknown; message?: unknown };
    return {
      code: typeof raw.code === 'string' ? raw.code : '',
      message: typeof raw.message === 'string' ? raw.message : '',
    };
  }
  return { code: '', message: typeof error === 'string' ? error : '' };
}

/**
 * Traduce los códigos de error de PostgreSQL a mensajes claros. El nombre
 * de la restricción (constraint) que viene en el mensaje ayuda a saber qué
 * dato se repitió.
 */
function translateDatabaseError(code: string, message: string): string | null {
  const lower = message.toLowerCase();
  switch (code) {
    case '23505': // valor repetido (unique)
      if (lower.includes('categories_name')) return 'Ya existe una categoría con ese nombre. Usa otro nombre.';
      if (lower.includes('username')) return 'Ese nombre de usuario ya está en uso.';
      if (lower.includes('idempotency')) return 'Este pedido ya se había enviado.';
      // Los RAISE propios con este código ya vienen en español.
      if (!lower.includes('duplicate key')) return message;
      return 'Ese dato ya existe. Usa un valor distinto.';
    case '23503': // referencia a algo que ya no existe (foreign key)
      return 'Uno de los elementos seleccionados ya no existe. Actualiza la lista e inténtalo de nuevo.';
    case '23502': // falta un dato obligatorio (not null)
      return 'Falta un dato obligatorio. Revisa el formulario.';
    case '23514': // no cumple una regla (check)
      if (lower.includes('price')) return 'El precio no es válido.';
      if (lower.includes('quantity')) return 'La cantidad de un producto no es válida (máximo 99).';
      return 'Algún dato no cumple las reglas permitidas. Revisa el formulario.';
    case '22003': // número fuera de rango
      return 'Un número es demasiado grande. Revisa el precio o las cantidades.';
    case '22001': // texto demasiado largo
      return 'Un texto es demasiado largo. Acórtalo e inténtalo de nuevo.';
    case '22P02': // formato inválido (por ejemplo, texto donde va un número)
      return 'Algún dato tiene un formato inválido. Revisa el formulario.';
    case '42501': // sin permiso
      // Nuestros RAISE con 42501 vienen en español ("Solo un administrador…").
      if (lower.includes('permission denied') || lower.includes('row-level security')) {
        return 'No tienes permiso para hacer esta acción.';
      }
      return message;
    case 'PGRST116':
      return 'No se encontró el registro. Actualiza la lista e inténtalo de nuevo.';
    case 'PGRST301':
    case 'PGRST303':
      return null; // sesión expirada, se trata como 'auth'
    default:
      return SPANISH_SERVER_CODES.has(code) ? message : null;
  }
}

/**
 * Clasifica cualquier error en un ClassifiedError con un mensaje en
 * español que el usuario pueda entender y que corresponda a lo que pasó.
 *
 * Orden: 1) red/timeout, 2) sesión expirada, 3) errores de la base por
 * código, 4) errores de Supabase Auth en inglés, 5) errores propios de la
 * app (sin código), 6) cualquier otro → mensaje genérico (nunca se
 * muestra un texto técnico en inglés).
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

  if (isNetworkError(error)) {
    return {
      kind: 'network',
      message: 'No hay conexión a internet. Verifica tu red e inténtalo de nuevo.',
      retryable: true,
      original: error,
    };
  }

  const { code, message } = readError(error);
  const lower = message.toLowerCase();

  if (
    code === 'PGRST301' ||
    code === 'PGRST303' ||
    lower.includes('jwt expired') ||
    lower.includes('invalid jwt') ||
    lower.includes('auth session missing') ||
    lower.includes('refresh token') ||
    lower.includes('invalid claim')
  ) {
    return {
      kind: 'auth',
      message: 'Tu sesión expiró. Vuelve a iniciar sesión.',
      retryable: false,
      original: error,
    };
  }

  if (code) {
    const translated = translateDatabaseError(code, message);
    if (translated) {
      return { kind: 'business', message: translated, retryable: false, original: error };
    }
  }

  const auth = AUTH_TRANSLATIONS.find(([needle]) => lower.includes(needle));
  if (auth) {
    return { kind: 'business', message: auth[1], retryable: false, original: error };
  }

  // Errores lanzados por la propia app (new Error('…') en español, sin código).
  if (!code && message && error instanceof Error && error.name === 'Error' && !looksTechnical(message)) {
    return { kind: 'business', message, retryable: false, original: error };
  }

  if (__DEV__) {
    // Ayuda a depurar: el mensaje técnico solo se ve en la consola de desarrollo.
    console.warn('[classifyError] error sin traducir:', code, message);
  }
  return {
    kind: 'unknown',
    message: 'No se pudo completar la operación. Inténtalo de nuevo en un momento.',
    retryable: false,
    original: error,
  };
}

/**
 * Detecta mensajes técnicos (en inglés o de código) que no deben llegar al
 * usuario, como "TypeError: undefined is not an object".
 */
function looksTechnical(message: string): boolean {
  return /^(TypeError|ReferenceError|SyntaxError|RangeError)\b|undefined|null is not|is not a function|<html/i.test(
    message,
  );
}
