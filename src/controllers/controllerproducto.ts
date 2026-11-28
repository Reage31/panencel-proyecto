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
import { useCallback, useEffect, useRef, useState } from 'react';
import { PickedImage, Product } from '../models/producto';
import {
  ProductInput,
  adjustStock as adjustStockRequest,
  deleteProduct,
  deleteProductImage,
  productImageUrl,
  setProductImage,
  uploadProductImage,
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

  // Copia de la lista para leerla dentro de callbacks (por ejemplo, la foto
  // de un producto que se va a borrar).
  const productsRef = useRef<Product[]>([]);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);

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
                    imagePath: change.imagePath,
                    imageUrl: productImageUrl(change.imagePath),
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
  // Devuelve el id del producto guardado (sirve para ponerle foto al crearlo).
  const save = useCallback(
    async (input: ProductInput, id?: string): Promise<string> => {
      let savedId: string;
      try {
        savedId = await saveProduct(input, id);
      } catch (cause) {
        // Al crear se hace un solo intento. Si falló por red, el producto
        // pudo haberse guardado de todos modos: se recarga la lista y, si ya
        // aparece con ese nombre, se toma como guardado (evita duplicados).
        if (!id && isNetworkError(cause)) {
          const latest = await refresh();
          const key = normalizeForCompare(input.name);
          const found = latest?.find((item) => normalizeForCompare(item.name) === key);
          if (found) return found.id;
        }
        throw cause;
      }
      await refresh();
      return savedId;
    },
    [refresh],
  );

  /**
   * Pone, cambia o quita (image = null) la foto de un producto: sube el
   * archivo a Storage, registra la ruta en la base y borra la foto anterior.
   * Si falla el registro, borra el archivo recién subido para no dejar basura.
   */
  const changeImage = useCallback(async (productId: string, image: PickedImage | null) => {
    const path = image ? await uploadProductImage(productId, image) : null;
    let previous: string | null;
    try {
      previous = await setProductImage(productId, path);
    } catch (cause) {
      if (path) void deleteProductImage(path);
      throw cause;
    }
    if (previous && previous !== path) void deleteProductImage(previous);
    setProducts((current) =>
      current.map((product) =>
        product.id === productId ? { ...product, imagePath: path, imageUrl: productImageUrl(path) } : product,
      ),
    );
  }, []);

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
      const imagePath = productsRef.current.find((product) => product.id === id)?.imagePath ?? null;
      await deleteProduct(id);
      // La foto ya no la usa nadie: se borra de Storage.
      void deleteProductImage(imagePath);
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

  return { products, loading, error, refresh, save, remove, adjustStock, changeImage };
}