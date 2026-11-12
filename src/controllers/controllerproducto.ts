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
  deleteProduct,
  listProducts,
  saveProduct,
} from '../repositories/repositoryproductos';
import { classifyError } from '../supabase/errors';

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
  const refresh = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError('');
    try {
      setProducts(await listProducts());
    } catch (cause) {
      setError(classifyError(cause).message);
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  // Carga inicial y cada vez que cambia `enabled`.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  /**
   * Guarda un producto.
   *
   * Si no existe el id crea uno nuevo; si existe el id edita el existente. Después del
   * guardado se refresca la lista para reflejar el estado real del
   * servidor (id asignado al crear, categorías actualizadas, etc).
   */
  const save = useCallback(
    async (input: ProductInput, id?: string) => {
      await saveProduct(input, id);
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

  return { products, loading, error, refresh, save, remove };
}