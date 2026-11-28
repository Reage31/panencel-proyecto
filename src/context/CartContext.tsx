import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Product } from '../models/producto';

/** Máximo de piezas por producto. Coincide con la regla del servidor (1 a 99). */
export const MAX_QTY = 99;

/**
 * Cuántas piezas de un producto se pueden tener en el carrito: lo que haya
 * en existencia, sin pasar del máximo por pedido.
 */
export function maxQtyFor(product: Product): number {
  return Math.max(0, Math.min(MAX_QTY, product.stock));
}

// Dónde se guarda el carrito en el teléfono.
const CART_STORAGE = 'panencel:cart';

export interface CartLine {
  product: Product;
  qty: number;
}

/** Un producto del carrito que se redujo porque ya no alcanzan las existencias. */
export interface CartAdjustment {
  productId: string;
  name: string;
  from: number;
  to: number; // 0 = se quitó del carrito porque se agotó
}

/**
 * Recorta el carrito a las existencias actuales. Devuelve el carrito nuevo
 * y la lista de productos que cambiaron (para avisar al cliente).
 */
function clampCart(
  cart: Record<string, number>,
  products: Product[],
): { next: Record<string, number>; changes: CartAdjustment[] } {
  const next: Record<string, number> = {};
  const changes: CartAdjustment[] = [];
  for (const [id, qty] of Object.entries(cart)) {
    const product = products.find((item) => item.id === id);
    if (!product) {
      next[id] = qty; // aún no carga ese producto: se deja igual
      continue;
    }
    const limit = maxQtyFor(product);
    if (qty > limit) {
      changes.push({ productId: id, name: product.name, from: qty, to: limit });
      if (limit > 0) next[id] = limit;
    } else {
      next[id] = qty;
    }
  }
  return { next, changes };
}

interface CartContextValue {
  cart: Record<string, number>; // id de producto -> cantidad
  lines: CartLine[]; // solo productos con cantidad > 0
  total: number;
  count: number;
  setProducts: (products: Product[]) => void;
  /** Productos que se redujeron por falta de existencias y aún no se avisan. */
  adjustments: CartAdjustment[];
  /** El cliente vio el aviso: se borra la lista. */
  dismissAdjustments: () => void;
  add: (p: Product) => void;
  /** Fija la cantidad exacta (0 quita el producto). No pasa de las existencias. */
  setQty: (p: Product, qty: number) => void;
  remove: (p: Product) => void;
  removeLine: (p: Product) => void;
  clear: () => void;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [products, setProductsState] = useState<Product[]>([]);
  const [adjustments, setAdjustments] = useState<Record<string, CartAdjustment>>({});
  const loadedRef = useRef(false);
  // Copias para leer el valor más reciente dentro de callbacks.
  const cartRef = useRef<Record<string, number>>({});
  const productsRef = useRef<Product[]>([]);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  /**
   * Recorta el carrito si ya no alcanzan las existencias y GUARDA la
   * cantidad recortada (no vuelve sola a la original si luego llegan más
   * piezas). Anota los cambios para mostrar el aviso al cliente.
   */
  const applyStockLimits = useCallback((current: Record<string, number>, list: Product[]) => {
    const { next, changes } = clampCart(current, list);
    if (changes.length === 0) return;
    cartRef.current = next;
    setCart(next);
    setAdjustments((prev) => {
      const merged = { ...prev };
      for (const change of changes) {
        // Si ya había un aviso de ese producto, se conserva la cantidad original.
        const before = merged[change.productId];
        merged[change.productId] = before ? { ...change, from: before.from } : change;
      }
      return merged;
    });
  }, []);

  // Recibe la lista de productos (y sus existencias) cada vez que cambia.
  const setProducts = useCallback(
    (list: Product[]) => {
      productsRef.current = list;
      setProductsState(list);
      applyStockLimits(cartRef.current, list);
    },
    [applyStockLimits],
  );

  const dismissAdjustments = useCallback(() => setAdjustments({}), []);

  // Al abrir la app recupera el carrito guardado, para no perderlo si la
  // app se cerró (por ejemplo, durante un corte de internet).
  useEffect(() => {
    AsyncStorage.getItem(CART_STORAGE)
      .then((raw) => {
        if (!raw) return;
        const saved = JSON.parse(raw) as Record<string, unknown>;
        const clean: Record<string, number> = {};
        for (const [id, qty] of Object.entries(saved)) {
          if (typeof qty === 'number' && Number.isInteger(qty) && qty > 0) {
            clean[id] = Math.min(qty, MAX_QTY);
          }
        }
        // Si el usuario ya agregó algo antes de que terminara de cargar, se respeta.
        if (Object.keys(cartRef.current).length > 0) return;
        cartRef.current = clean;
        setCart(clean);
        // El carrito guardado puede tener más piezas de las que hay ahora.
        applyStockLimits(clean, productsRef.current);
      })
      .catch(() => undefined)
      .finally(() => {
        loadedRef.current = true;
      });
  }, [applyStockLimits]);

  // Guarda el carrito cada vez que cambia (solo después de haberlo cargado).
  useEffect(() => {
    if (!loadedRef.current) return;
    void AsyncStorage.setItem(CART_STORAGE, JSON.stringify(cart)).catch(() => undefined);
  }, [cart]);

  // Suma una pieza sin pasar de las existencias ni del máximo por pedido.
  const add = useCallback(
    (p: Product) =>
      setCart((prev) => {
        const qty = Math.min((prev[p.id] ?? 0) + 1, maxQtyFor(p));
        return qty > 0 ? { ...prev, [p.id]: qty } : prev;
      }),
    [],
  );

  // Pone la cantidad que escribió el cliente, recortada a lo disponible.
  const setQty = useCallback((p: Product, qty: number) => {
    setCart((prev) => {
      const next = { ...prev };
      const value = Math.max(0, Math.min(Math.floor(qty), maxQtyFor(p)));
      if (value === 0) delete next[p.id];
      else next[p.id] = value;
      return next;
    });
  }, []);

  const remove = useCallback((p: Product) => {
    setCart((prev) => {
      // Parte de lo que se ve (recortado a existencias) para que "−" reste uno visible.
      const q = Math.min(prev[p.id] ?? 0, maxQtyFor(p)) - 1;
      const next = { ...prev };
      if (q <= 0) delete next[p.id];
      else next[p.id] = q;
      return next;
    });
  }, []);

  const removeLine = useCallback((p: Product) => {
    setCart((prev) => {
      const next = { ...prev };
      delete next[p.id];
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    setCart({});
    setAdjustments({});
  }, []);

  const value = useMemo<CartContextValue>(() => {
    const lines: CartLine[] = [];
    // Carrito recortado a las existencias actuales (por ejemplo, si otro
    // cliente apartó las últimas piezas, aquí ya no aparecen).
    const visibleCart: Record<string, number> = {};
    let total = 0;
    let count = 0;
    for (const product of products) {
      const qty = Math.min(cart[product.id] ?? 0, maxQtyFor(product));
      if (qty > 0) {
        visibleCart[product.id] = qty;
        lines.push({ product, qty });
        total += qty * product.price;
        count += qty;
      }
    }
    return {
      cart: visibleCart,
      lines,
      total,
      count,
      setProducts,
      adjustments: Object.values(adjustments),
      dismissAdjustments,
      add,
      setQty,
      remove,
      removeLine,
      clear,
    };
  }, [cart, products, adjustments, setProducts, dismissAdjustments, add, setQty, remove, removeLine, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart debe usarse dentro de <CartProvider>');
  return ctx;
}
