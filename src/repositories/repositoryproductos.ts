/**
 * ─────────────────────────────────────────────────────────────────────────
 * Repositorio de productos
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Acceso a datos de la tabla products y su tabla intermedia con
 *   categorías (category_products). Cada función devuelve modelos de
 *   dominio (Product) o ejecuta una operación contra Supabase, sin
 *   conocer React.
 *
 * Modelo de datos relacionado:
 *   products (1) ──< category_products >── (N) categories
 *
 *   La lista de productos se enriquece en memoria con el nombre de las
 *   categorías a las que pertenece cada uno, para que la pantalla del
 *   cliente y la del administrador puedan mostrar "Concha · Pan dulce"
 *   sin una segunda consulta por producto.
 *
 * Capas que atraviesa:
 *   ProductsScreen / MenuScreen → useProductsController → repositoryproductos
 *     → Supabase
 *
 * Resiliencia diferenciada:
 *   - listProducts: retry completo (es lectura idempotente).
 *   - saveProduct: retry completo si es UPDATE (idempotente), 1 solo
 *     intento si es INSERT (evita duplicados si la respuesta se pierde).
 *   - deleteProduct: retry completo (idempotente, borrar dos veces es
 *     equivalente a borrar una).
 * ─────────────────────────────────────────────────────────────────────────
 */
import { PickedImage, Product } from '../models/producto';
import { requireSupabase } from '../supabase/client';
import { decode } from 'base64-arraybuffer';
import { generateUUID, withRetry } from '../supabase/async';

// Bucket de Supabase Storage donde viven las fotos de productos.
const IMAGE_BUCKET = 'productos';

/** Convierte la ruta guardada en la base en la dirección pública de la foto. */
export function productImageUrl(path: string | null): string | null {
  if (!path) return null;
  try {
    return requireSupabase().storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
  } catch {
    return null;
  }
}

export interface ProductInput {
  name: string;
  description: string;
  emoji: string;
  price: number;
  available: boolean;
  catalogIds: string[];
  /** Solo al crear: existencias con las que empieza el producto. */
  initialStock?: number;
}

/**
 * Carga todos los productos con sus categorías.
 *
 * Tres SELECT en paralelo con Promise.all para reducir latencia:
 *   - products: id, name, description, price, emoji, is_available
 *   - categories: id, name (solo lo necesario para el nombre)
 *   - category_products: pares (category_id, product_id)
 *
 * Después del Promise.all se construyen dos mapas en memoria para hacer
 * la agregación en O(n) en lugar de O(n²):
 *   - catalogNames: category_id → nombre de la categoría
 *   - productCatalogs: product_id → array de category_ids
 *
 * El modelo de dominio que retorna incluye:
 *   - category: string con los nombres separados por coma (para renderizar)
 *   - catalogIds: array crudo de ids (para editar y filtrar por categoría)
 *
 * La política RLS products_read_available_or_admin filtra automáticamente:
 * un cliente solo ve productos con is_available = true, mientras que un
 * admin ve todos. La misma query devuelve distinto conjunto según el JWT.
 */
export async function listProducts(): Promise<Product[]> {
  return withRetry(
    async () => {
      const client = requireSupabase();
      const [productsResult, categoriesResult, linksResult] = await Promise.all([
        client
          .from('products')
          .select('id, name, description, price, emoji, is_available, stock, image_path')
          .order('name'),
        client.from('categories').select('id, name'),
        client.from('category_products').select('category_id, product_id'),
      ]);

      if (productsResult.error) throw productsResult.error;
      if (categoriesResult.error) throw categoriesResult.error;
      if (linksResult.error) throw linksResult.error;

      const catalogNames = new Map(
        categoriesResult.data.map((category) => [category.id, category.name]),
      );
      const productCatalogs = new Map<string, string[]>();
      for (const link of linksResult.data) {
        const ids = productCatalogs.get(link.product_id) ?? [];
        ids.push(link.category_id);
        productCatalogs.set(link.product_id, ids);
      }

      return productsResult.data.map((product) => {
        const catalogIds = productCatalogs.get(product.id) ?? [];
        return {
          id: product.id,
          name: product.name,
          description: product.description,
          category: catalogIds
            .map((id) => catalogNames.get(id))
            .filter((name): name is string => Boolean(name))
            .join(', '),
          price: Number(product.price),
          emoji: product.emoji,
          available: product.is_available,
          catalogIds,
          stock: product.stock ?? 0,
          imagePath: product.image_path ?? null,
          imageUrl: productImageUrl(product.image_path ?? null),
        };
      });
    },
    { label: 'cargar productos' },
  );
}

/**
 * Crea o actualiza un producto y sincroniza sus categorías.
 *
 * La RPC admin_save_product hace en una sola transacción:
 *   - INSERT si productId es null, UPDATE si existe.
 *   - DELETE + INSERT de los vínculos en category_products para dejarlos
 *     exactamente como llegaron en p_category_ids.
 *
 * Esa atomicidad es importante: si el servidor falla entre los dos pasos,
 * la transacción entera hace rollback y no queda un producto sin categorías
 * o con una mezcla de vínculos viejos y nuevos.
 *
 * Por qué el retry es diferente en create vs update:
 *   - UPDATE (productId definido): la operación es idempotente. Si withRetry
 *     reintenta tras un timeout, el segundo intento aplica los mismos valores
 *     sobre la misma fila. El resultado es idéntico. Retry completo seguro.
 *   - INSERT (productId null): un reintento tras timeout podría crear el
 *     producto dos veces, porque la base asignaría un id nuevo a cada INSERT.
 *     Por eso se limita a 1 solo intento. Si la red falla, el usuario ve el
 *     error y decide manualmente si reintentar.
 *
 * La RPC valida is_admin() al inicio, así que aunque alguien manipule el
 * cliente, no puede crear ni modificar productos sin ser administrador.
 */
export async function saveProduct(
  input: ProductInput,
  productId?: string,
): Promise<string> {
  const options = productId
    ? { label: 'guardar producto' }
    : { label: 'crear producto', attempts: 1 };

  return withRetry(
    async () => {
      const { data, error } = await requireSupabase().rpc('admin_save_product', {
        p_product_id: productId ?? null,
        p_name: input.name,
        p_description: input.description,
        p_emoji: input.emoji,
        p_price: input.price,
        p_is_available: input.available,
        p_category_ids: input.catalogIds,
        p_initial_stock: productId ? 0 : input.initialStock ?? 0,
      });
      if (error) throw error;
      return data as string;
    },
    options,
  );
}

/**
 * Elimina un producto por su ID.
 *
 * La FK de order_items.product_id es ON DELETE SET NULL, y order_items
 * guarda product_name y unit_price desnormalizados al crear el pedido. Eso
 * significa que:
 *   - El producto desaparece de products y category_products.
 *   - Los renglones históricos de pedidos conservan el nombre y el precio
 *     con el que se compraron, así que los reportes históricos siguen
 *     siendo correctos.
 *   - La columna product_id en esos renglones queda en NULL, indicando que
 *     el producto ya no existe.
 *
 * Delete es idempotente: si el producto ya fue borrado, la operación
 * igual termina sin error en la base. Retry completo seguro.
 *
 * La política RLS products_admin_manage impide que alguien que no sea admin
 * ejecute este DELETE, aunque la llamada llegue al endpoint.
 */
export async function deleteProduct(productId: string): Promise<void> {
  return withRetry(
    async () => {
      const { error } = await requireSupabase()
        .from('products')
        .delete()
        .eq('id', productId);
      if (error) throw error;
    },
    { label: 'eliminar producto' },
  );
}

/**
 * Suma (delta positivo) o resta (delta negativo) existencias de un producto.
 * `requestId` identifica el movimiento: si la red falla y se reintenta con
 * el mismo id, el servidor no lo aplica dos veces. Devuelve las existencias
 * nuevas.
 */
export async function adjustStock(
  productId: string,
  delta: number,
  requestId: string,
): Promise<number> {
  return withRetry(
    async () => {
      const { data, error } = await requireSupabase().rpc('admin_adjust_stock', {
        p_product_id: productId,
        p_delta: delta,
        p_request_id: requestId,
      });
      if (error) throw error;
      return Number((data as { stock?: number } | null)?.stock ?? 0);
    },
    { label: 'cambiar existencias' },
  );
}

/** Cambios de un producto que llegan en tiempo real desde la base. */
export interface ProductLiveChange {
  id: string;
  stock: number;
  available: boolean;
  price: number;
  name: string;
  description: string;
  emoji: string;
  imagePath: string | null;
}

/**
 * Escucha en tiempo real (Supabase Realtime, por WebSocket) los cambios de
 * la tabla products. Cuando se edita un producto (por ejemplo, cambian sus
 * existencias al apartar o al sumar/restar), llama a `onUpdate` con los
 * datos nuevos. Si se crea o borra uno, llama a `onListChanged` para
 * recargar la lista completa. `onReconnected` avisa cuando la conexión se
 * recupera tras un corte, para recargar lo que se haya perdido.
 * Devuelve una función para dejar de escuchar.
 */
export function subscribeToProducts(handlers: {
  onUpdate: (change: ProductLiveChange) => void;
  onListChanged: () => void;
  onReconnected: () => void;
}): () => void {
  const client = requireSupabase();
  let connectedBefore = false;
  const channel = client
    .channel('panencel-productos')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'products' },
      (payload) => {
        if (payload.eventType === 'UPDATE') {
          const row = payload.new as Record<string, unknown>;
          handlers.onUpdate({
            id: String(row.id),
            stock: Number(row.stock ?? 0),
            available: Boolean(row.is_available),
            price: Number(row.price ?? 0),
            name: String(row.name ?? ''),
            description: String(row.description ?? ''),
            emoji: String(row.emoji ?? ''),
            imagePath: (row.image_path as string | null) ?? null,
          });
        } else {
          handlers.onListChanged();
        }
      },
    )
    .subscribe((status) => {
      if (status !== 'SUBSCRIBED') return;
      // La primera conexión no necesita recargar (la lista ya se cargó).
      if (connectedBefore) handlers.onReconnected();
      connectedBefore = true;
    });

  return () => {
    void client.removeChannel(channel);
  };
}

/**
 * Sube la foto de un producto a Storage y devuelve su ruta. En React Native
 * Supabase necesita el archivo como ArrayBuffer, por eso se convierte desde
 * base64. La ruta es única ("<id>/<uuid>.jpg") y se sube con upsert, así que
 * un reintento por corte de red sobrescribe el mismo archivo sin duplicar.
 */
export async function uploadProductImage(productId: string, image: PickedImage): Promise<string> {
  const extension = image.mimeType === 'image/png' ? 'png' : image.mimeType === 'image/webp' ? 'webp' : 'jpg';
  const path = `${productId}/${generateUUID()}.${extension}`;
  const body = decode(image.base64);
  return withRetry(
    async () => {
      const { error } = await requireSupabase()
        .storage.from(IMAGE_BUCKET)
        .upload(path, body, { contentType: image.mimeType, upsert: true });
      if (error) throw error;
      return path;
    },
    { label: 'subir foto', timeoutMs: 30000 },
  );
}

/**
 * Registra en la base la foto del producto (o la quita con null) y
 * devuelve la ruta de la foto anterior, para borrar ese archivo.
 */
export async function setProductImage(productId: string, path: string | null): Promise<string | null> {
  return withRetry(
    async () => {
      const { data, error } = await requireSupabase().rpc('admin_set_product_image', {
        p_product_id: productId,
        p_image_path: path,
      });
      if (error) throw error;
      const result = (data ?? {}) as { previous_path?: string | null };
      return result.previous_path ?? null;
    },
    { label: 'guardar foto' },
  );
}

/** Borra un archivo de foto de Storage. Si falla, no detiene nada. */
export async function deleteProductImage(path: string | null): Promise<void> {
  if (!path) return;
  try {
    await requireSupabase().storage.from(IMAGE_BUCKET).remove([path]);
  } catch {
    // Un archivo viejo que no se pudo borrar no afecta al usuario.
  }
}
