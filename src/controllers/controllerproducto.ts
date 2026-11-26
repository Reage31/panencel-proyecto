/**
 * ─────────────────────────────────────────────────────────────────────────
 * Controller de productos
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Mantener la lista de productos con sus categorías y exponer las
 *   operaciones CRUD a la pantalla. El modelo de dominio que entrega ya
 *   incluye el nombre de las categorías concatenado, así que la pantalla
 *   puede renderizar "Concha · Pan dulce" sin JOINs locales ni cálculos
 *   adicionales.
 *
 * Capas que atraviesa:
 *   Pantalla → useProductsController → repositoryproductos → Supabase
 * ─────────────────────────────────────────────────────────────────────────
 */
import { useCallback, useEffect, useState } from 'react';
import { Product } from '../models/producto';
import {
  ProductInput,
  adjustStock as adjustStockRequest,
  deleteProduct,
  listProducts,
  saveProduct,
  subscribeToProducts,
} from '../repositories/repositoryproductos';
import { classifyError } from '../supabase/servererrors';
import { generateUUID, isNetworkError } from '../supabase/async';
import { normalizeForCompare } from '../supabase/localerrors';

export function useProductsController(enabled: boolean = true) {
  // Lista de productos enriquecida con el nombre de sus categorías.
  const [products, setProducts] = useState<Product[]>([]);

  // Indicador de carga para el spinner.
  const [loading, setLoading] = useState(true);

  // Mensaje de error ya clasificado.
  const [error, setError] = useState('');

  /**
   * Carga todos los productos desde el repositorio.
   *
   * El repositorio hace tres SELECT en paralelo (products, categories,
   * category_products) y compone el modelo final en memoria. Aquí solo
   * guardamos el resultado y actualizamos el estado reactivo.
   */
  const refresh = useCallback(async (): Promise<Product[] | null> => {
    if (!enabled) return null;
    setLoading(true);
    setError('');
    try {
      const latest = await listProducts();
      setProducts(latest);
      return latest;
    } catch (cause) {
      setError(classifyError(cause).message);
      return null;
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  // Carga inicial y cada vez que cambia `enabled`.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Tiempo real: cuando cambian existencias, precio o disponibilidad de un
  // producto en la base, se actualiza solo ese producto en la lista sin
  // recargar. Si se crea o borra uno, o se recupera la conexión, se recarga.
  useEffect(() => {
    if (!enabled) return;
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = subscribeToProducts({
        onUpdate: (change) =>
          setProducts((current) =>
            current.map((product) =>
              product.id === change.id
                ? {
                    ...product,
                    stock: change.stock,
                    available: change.available,
                    price: change.price,
                    name: change.name,
                    description: change.description,
                    emoji: change.emoji,
                  }
                : product,
            ),
          ),
        onListChanged: () => void refresh(),
        onReconnected: () => void refresh(),
      });
    } catch {
      // Sin configuración de Supabase no hay tiempo real; la lista sigue
      // funcionando con recargas normales.
    }
    return () => unsubscribe?.();
  }, [enabled, refresh]);

  /**
   * Guarda un producto.
   *
   * Si no existe el id crea uno nuevo; si existe el id edita el existente. Después del
   * guardado se refresca la lista para reflejar el estado real del
   * servidor (id asignado al crear, categorías actualizadas, etc).
   */
  const save = useCallback(
    async (input: ProductInput, id?: string) => {
      try {
        await saveProduct(input, id);
      } catch (cause) {
        // Al crear se hace un solo intento. Si falló por red, la producto
        // pudo haberse guardado de todos modos: se recarga la lista y, si ya
        // aparece con ese nombre, se toma como guardada (evita duplicados).
        if (!id && isNetworkError(cause)) {
          const latest = await refresh();
          const key = normalizeForCompare(input.name);
          if (latest?.some((item) => normalizeForCompare(item.name) === key)) return;
        }
        throw cause;
      }
      await refresh();
    },
    [refresh],
  );

  /**
   * Elimina un producto por su id.
   *
   * Los renglones históricos en order_items conservan product_name y
   * unit_price aunque el producto desaparezca, porque la base guarda esos
   * datos desnormalizados al crear el pedido. Así los reportes históricos
   * siguen siendo correctos.
   */
  const remove = useCallback(
    async (id: string) => {
      await deleteProduct(id);
      await refresh();
    },
    [refresh],
  );

  /**
   * Suma o resta existencias. Genera un id por movimiento para que, si la
   * red falla y se reintenta, el servidor no lo aplique dos veces. Devuelve
   * las existencias nuevas y actualiza ese producto en la lista.
   */
  const adjustStock = useCallback(async (id: string, delta: number): Promise<number> => {
    const stock = await adjustStockRequest(id, delta, generateUUID());
    setProducts((current) =>
      current.map((product) => (product.id === id ? { ...product, stock } : product)),
    );
    return stock;
  }, []);

  return { products, loading, error, refresh, save, remove, adjustStock };
}