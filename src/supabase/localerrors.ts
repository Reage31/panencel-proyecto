/**
 * ─────────────────────────────────────────────────────────────────────────
 * Errores locales: validación de formularios
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Revisa lo que escribe el usuario ANTES de mandarlo al servidor. Cada
 * función devuelve un texto con el error en español, o '' si el dato está
 * bien, para mostrarlo justo debajo del campo que está mal.
 *
 * Pareja de servererrors.ts: este archivo detecta errores en el teléfono
 * (datos mal escritos); servererrors.ts traduce los que devuelve el
 * servidor o la red. El servidor vuelve a validar todo; esto solo sirve
 * para avisar antes y con mensajes más claros.
 * ─────────────────────────────────────────────────────────────────────────
 */

/** Errores por campo: { nombre: 'Escribe un nombre', precio: '' … }. */
export type FieldErrors<K extends string> = Partial<Record<K, string>>;

const LETTER = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,30}$/;
const PERSON_NAME_REGEX = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ' .-]+$/;

/** Límites que usan los formularios (también sirven para maxLength). */
export const LIMITS = {
  personName: 80,
  productName: 100,
  catalogName: 100,
  description: 500,
  maxPrice: 10000,
  passwordMin: 6,
  passwordMax: 72,
};

/** Devuelve true si el formulario no tiene ningún error. */
export function isValid<K extends string>(errors: FieldErrors<K>): boolean {
  return Object.values(errors).every((message) => !message);
}

/** Cuenta cuántas letras tiene un texto (incluye acentos y ñ). */
function countLetters(text: string): number {
  return (text.match(LETTER) ?? []).length;
}

/**
 * Prepara un texto para compararlo: minúsculas, sin acentos y sin espacios
 * dobles. Así "Pan Dulce" y "pan  dulce" cuentan como el mismo nombre.
 */
export function normalizeForCompare(text: string): string {
  const base = text.trim().replace(/\s+/g, ' ').toLowerCase();
  return typeof base.normalize === 'function'
    ? base.normalize('NFD').replace(/[̀-ͯ]/g, '')
    : base;
}

/** Nombre de una persona: obligatorio, con letras y sin números ni símbolos raros. */
export function validatePersonName(value: string): string {
  const name = value.trim();
  if (!name) return 'Escribe tu nombre.';
  if (name.length < 2) return 'El nombre es demasiado corto.';
  if (name.length > LIMITS.personName) return `Máximo ${LIMITS.personName} caracteres.`;
  if (!PERSON_NAME_REGEX.test(name)) return 'El nombre solo puede tener letras, espacios, puntos o guiones.';
  if (countLetters(name) < 2) return 'Escribe un nombre real.';
  return '';
}

/** Correo electrónico con formato nombre@dominio.ext. */
export function validateEmail(value: string): string {
  const email = value.trim();
  if (!email) return 'Escribe tu correo.';
  if (/\s/.test(email)) return 'El correo no puede tener espacios.';
  if (!EMAIL_REGEX.test(email)) return 'El correo no es válido. Ejemplo: nombre@correo.com';
  return '';
}

/** Nombre de usuario: 3 a 30 letras, números o guion bajo. `required` decide si puede ir vacío. */
export function validateUsername(value: string, required: boolean): string {
  const username = value.trim();
  if (!username) return required ? 'Escribe un nombre de usuario.' : '';
  if (username.length < 3) return 'Debe tener al menos 3 caracteres.';
  if (username.length > 30) return 'Máximo 30 caracteres.';
  if (!USERNAME_REGEX.test(username)) return 'Solo letras sin acentos, números y guion bajo (_). Sin espacios.';
  if (!/[a-zA-Z]/.test(username)) return 'Debe incluir al menos una letra.';
  return '';
}

/** Contraseña nueva: largo mínimo, al menos una letra y un número, y no repetir un solo carácter. */
export function validateNewPassword(value: string): string {
  if (!value) return 'Escribe una contraseña.';
  if (value.length < LIMITS.passwordMin) return `Debe tener al menos ${LIMITS.passwordMin} caracteres.`;
  if (value.length > LIMITS.passwordMax) return `Máximo ${LIMITS.passwordMax} caracteres.`;
  if (/^\s|\s$/.test(value)) return 'No puede empezar ni terminar con espacios.';
  if (/^(.)\1+$/.test(value)) return 'No uses el mismo carácter repetido.';
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) return 'Usa al menos una letra y un número.';
  return '';
}

/** Confirmación de contraseña: debe ser igual a la primera. */
export function validatePasswordConfirm(password: string, confirm: string): string {
  if (!confirm) return 'Repite la contraseña.';
  if (password !== confirm) return 'Las contraseñas no coinciden.';
  return '';
}

/**
 * Convierte el texto del precio a número y lo revisa. Acepta "25", "25.5"
 * o "25,50". Rechaza vacío, letras, más de 2 decimales, 0 y precios
 * absurdos (más de $10,000).
 */
export function parsePrice(value: string): { price: number | null; error: string } {
  const text = value.trim().replace(',', '.');
  if (!text) return { price: null, error: 'Escribe el precio.' };
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    return { price: null, error: 'Solo números, con máximo 2 decimales. Ejemplo: 25.50' };
  }
  const price = Number(text);
  if (price <= 0) return { price: null, error: 'El precio debe ser mayor a $0.' };
  if (price > LIMITS.maxPrice) {
    return { price: null, error: `El precio no puede ser mayor a $${LIMITS.maxPrice.toLocaleString('es-MX')}.` };
  }
  return { price, error: '' };
}

/**
 * Nombre de un producto o categoría: obligatorio, con letras y sin repetirse.
 * `existing` son los nombres que ya existen (sin el que se está editando).
 */
export function validateItemName(
  value: string,
  existing: string[],
  kind: 'producto' | 'categoría',
): string {
  const name = value.trim();
  const max = kind === 'producto' ? LIMITS.productName : LIMITS.catalogName;
  if (!name) return `Escribe el nombre de${kind === 'producto' ? 'l producto' : ' la categoría'}.`;
  if (name.length < 2) return 'El nombre es demasiado corto.';
  if (name.length > max) return `Máximo ${max} caracteres.`;
  if (countLetters(name) < 2) return 'El nombre debe tener al menos 2 letras (no solo números o símbolos).';
  const key = normalizeForCompare(name);
  if (existing.some((other) => normalizeForCompare(other) === key)) {
    return kind === 'producto'
      ? 'Ya existe un producto con ese nombre.'
      : 'Ya existe una categoría con ese nombre.';
  }
  return '';
}

/** Descripción opcional: si se escribe, debe tener letras y no pasar del límite. */
export function validateDescription(value: string): string {
  const text = value.trim();
  if (!text) return '';
  if (text.length > LIMITS.description) return `Máximo ${LIMITS.description} caracteres.`;
  if (countLetters(text) < 3) return 'La descripción debe tener texto con sentido, no solo símbolos.';
  return '';
}

/** Emoji del producto: opcional, pero no puede tener letras ni números. */
export function validateEmoji(value: string): string {
  const text = value.trim();
  if (!text) return '';
  if (/[A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ]/.test(text)) return 'Usa solo un emoji, por ejemplo 🥐. Sin letras ni números.';
  return '';
}

/** Nombre del titular de la tarjeta: al menos nombre y apellido, solo letras. */
export function validateCardHolder(value: string): string {
  const name = value.trim();
  if (!name) return 'Escribe el nombre del titular.';
  if (!PERSON_NAME_REGEX.test(name)) return 'Solo letras y espacios.';
  if (name.split(/\s+/).length < 2) return 'Escribe nombre y apellido.';
  return '';
}

/**
 * Número de tarjeta: 16 dígitos y que pase el algoritmo de Luhn (la
 * verificación matemática que tienen todas las tarjetas reales).
 */
export function validateCardNumber(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (!digits) return 'Escribe el número de la tarjeta.';
  if (digits.length !== 16) return 'El número debe tener 16 dígitos.';
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  if (sum % 10 !== 0) return 'El número de tarjeta no es válido. Revísalo.';
  return '';
}

/** Vencimiento MM / AA: mes de 01 a 12, no vencida y no más de 20 años adelante. */
export function validateCardExpiry(value: string, now: Date = new Date()): string {
  const digits = value.replace(/\D/g, '');
  if (!digits) return 'Escribe la fecha de vencimiento.';
  if (digits.length !== 4) return 'Usa el formato MM / AA.';
  const month = Number(digits.slice(0, 2));
  const year = 2000 + Number(digits.slice(2));
  if (month < 1 || month > 12) return 'El mes debe ser de 01 a 12.';
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  if (year < currentYear || (year === currentYear && month < currentMonth)) return 'La tarjeta está vencida.';
  if (year > currentYear + 20) return 'La fecha de vencimiento no es válida.';
  return '';
}

/** CVV: 3 o 4 dígitos. */
export function validateCvv(value: string): string {
  if (!value) return 'Escribe el CVV.';
  if (!/^\d{3,4}$/.test(value)) return 'El CVV tiene 3 o 4 dígitos.';
  return '';
}

/**
 * Existencias iniciales de un producto nuevo: número entero de 0 a 10,000.
 * Vacío cuenta como 0.
 */
export function parseInitialStock(value: string): { stock: number | null; error: string } {
  const text = value.trim();
  if (!text) return { stock: 0, error: '' };
  if (!/^\d+$/.test(text)) return { stock: null, error: 'Escribe un número entero, sin decimales ni signos.' };
  const stock = Number(text);
  if (stock > 10000) return { stock: null, error: 'Máximo 10,000 piezas.' };
  return { stock, error: '' };
}

/**
 * Cantidad a sumar o restar de existencias: entero de 1 a 10,000. Si es
 * para restar, no puede ser mayor que las existencias actuales.
 */
export function parseStockAmount(
  value: string,
  mode: 'sumar' | 'restar',
  currentStock: number,
): { amount: number | null; error: string } {
  const text = value.trim();
  if (!text) return { amount: null, error: 'Escribe cuántas piezas.' };
  if (!/^\d+$/.test(text)) return { amount: null, error: 'Escribe un número entero, sin decimales ni signos.' };
  const amount = Number(text);
  if (amount === 0) return { amount: null, error: 'La cantidad debe ser mayor a 0.' };
  if (amount > 10000) return { amount: null, error: 'Máximo 10,000 piezas por movimiento.' };
  if (mode === 'restar' && amount > currentStock) {
    return { amount: null, error: `Solo hay ${currentStock} en existencia; no puedes restar ${amount}.` };
  }
  return { amount, error: '' };
}

/**
 * Cantidad de un producto escrita a mano en el carrito: número entero de 0
 * a `max` (las existencias, o 99 como máximo). 0 significa quitarlo.
 */
export function parseCartQuantity(value: string, max: number): { qty: number | null; error: string } {
  const text = value.trim();
  if (!text) return { qty: null, error: 'Escribe cuántas piezas quieres.' };
  if (!/^\d+$/.test(text)) return { qty: null, error: 'Escribe un número entero, sin decimales ni signos.' };
  const qty = Number(text);
  if (qty > max) {
    return {
      qty: null,
      error: max >= 99 ? 'El máximo por pedido es 99 piezas.' : `Solo hay ${max} en existencia.`,
    };
  }
  return { qty, error: '' };
}

/** Tamaño máximo de una foto de producto (igual que el límite del bucket). */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/**
 * Revisa la foto elegida: que sea JPG, PNG o WebP y que no pase de 2 MB.
 * El tamaño se calcula del base64 si el teléfono no lo informa.
 */
export function validateProductImage(image: {
  base64?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
}): string {
  if (!image.base64) return 'No se pudo leer la foto. Intenta con otra.';
  const type = image.mimeType ?? 'image/jpeg';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) {
    return 'Ese tipo de imagen no se permite. Usa una foto JPG, PNG o WebP.';
  }
  const bytes = image.fileSize ?? Math.floor((image.base64.length * 3) / 4);
  if (bytes > MAX_IMAGE_BYTES) {
    return `La foto pesa ${(bytes / 1024 / 1024).toFixed(1)} MB y el máximo es 2 MB. Recórtala o elige otra.`;
  }
  return '';
}
