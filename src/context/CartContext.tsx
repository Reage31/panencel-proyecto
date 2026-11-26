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

interface CartContextValue {
  cart: Record<string, number>; // id de producto -> cantidad
  lines: CartLine[]; // solo productos con cantidad > 0
  total: number;
  count: number;
  setProducts: (products: Product[]) => void;
  add: (p: Product) => void;
  remove: (p: Product) => void;
  removeLine: (p: Product) => void;
  clear: () => void;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [products, setProducts] = useState<Product[]>([]);
  const loadedRef = useRef(false);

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
        setCart((current) => (Object.keys(current).length > 0 ? current : clean));
      })
      .catch(() => undefined)
      .finally(() => {
        loadedRef.current = true;
      });
  }, []);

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

  const clear = useCallback(() => setCart({}), []);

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
    return { cart: visibleCart, lines, total, count, setProducts, add, remove, removeLine, clear };
  }, [cart, products, setProducts, add, remove, removeLine, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart debe usarse dentro de <CartProvider>');
  return ctx;
}
