/**
 * ─────────────────────────────────────────────────────────────────────────
 * Repositorio de categorías (catálogos)
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Acceso a datos de la tabla categories y su tabla intermedia
 *   category_products. Cada función devuelve modelos de dominio (Catalog)
 *   o ejecuta una operación contra Supabase, sin conocer React.
 *
 * Modelo de datos relacionado:
 *   categories (1) ──< category_products >── (N) products
 *
 *   Una categoría agrupa productos mediante la tabla intermedia. Esa es
 *   la razón por la que listCatalogs hace dos consultas: una para las
 *   categorías y otra para los vínculos, y los combina en memoria antes
 *   de devolver el modelo.
 *
 * Capas que atraviesa:
 *   CatalogsScreen → useCatalogsController → repositorycatalogos → Supabase
 *
 * Resiliencia diferenciada:
 *   - listCatalogs: retry completo (lectura idempotente).
 *   - saveCatalog: retry completo si es UPDATE (idempotente), 1 solo
 *     intento si es INSERT (evita duplicados si la respuesta se pierde).
 *   - deleteCatalog: retry completo (borrar dos veces es equivalente a
 *     borrar una).
 * ─────────────────────────────────────────────────────────────────────────
 */
import { Catalog } from '../models/catalogo';
import { requireSupabase } from '../supabase/client';
import { withRetry } from '../supabase/async';

export type CatalogInput = Omit<Catalog, 'id'>;

/**
 * Carga todas las categorías con sus productos asignados.
 *
 * Se ejecutan dos SELECT en paralelo con Promise.all para reducir latencia:
 *   - categories: id, name, description, is_active (ordenados por nombre)
 *   - category_products: la tabla intermedia con pares (category_id, product_id)
 *
 * El mapeo final hace dos cosas:
 *   1. Convierte is_active (boolean) en el status 'active' | 'inactive'
 *      que usa el modelo de dominio.
 *   2. Filtra los links por category_id y agrega los productIds
 *      correspondientes a cada categoría.
 *
 * La política RLS categories_read_active_or_admin permite que un cliente
 * vea solo categorías activas, mientras que un admin ve todas. El mismo
 * SELECT devuelve distinto conjunto de filas según el JWT del usuario.
 *
 * Retry completo porque es una lectura idempotente.
 */
export async function listCatalogs(): Promise<Catalog[]> {
  return withRetry(
    async () => {
      const client = requireSupabase();
      const [categoriesResult, linksResult] = await Promise.all([
        client
          .from('categories')
          .select('id, name, description, is_active')
          .order('name'),
        client.from('category_products').select('category_id, product_id'),
      ]);

      if (categoriesResult.error) throw categoriesResult.error;
      if (linksResult.error) throw linksResult.error;

      return categoriesResult.data.map((category) => ({
        id: category.id,
        name: category.name,
        description: category.description,
        status: category.is_active ? 'active' : 'inactive',
        productIds: linksResult.data
          .filter((link) => link.category_id === category.id)
          .map((link) => link.product_id),
      }));
    },
    { label: 'cargar categorías' },
  );
}

/**
 * Crea o actualiza una categoría junto con sus productos asignados.
 *
 * Toda la operación viaja en una sola llamada al RPC admin_save_category,
 * que ejecuta en la misma transacción:
 *   1. INSERT si catalogId es null, UPDATE si existe.
 *   2. DELETE + INSERT de los vínculos en category_products para dejarlos
 *      exactamente como llegaron en p_product_ids.
 *
 * Esa atomicidad es importante: si el servidor falla entre los dos pasos,
 * la transacción entera hace rollback y no queda una categoría sin
 * productos o con una mezcla de vínculos viejos y nuevos.
 *
 * Por qué el retry es diferente en create vs update:
 *   - UPDATE (catalogId definido): la operación es idempotente. Si withRetry
 *     reintenta tras un timeout, el segundo intento aplica los mismos
 *     valores sobre la misma fila. El resultado es idéntico. Retry completo
 *     seguro.
 *   - INSERT (catalogId null): un reintento tras timeout podría crear la
 *     categoría dos veces, porque la base asignaría un id nuevo a cada
 *     INSERT. Por eso se limita a 1 solo intento. Si la red falla, el
 *     usuario ve el error y decide manualmente si reintentar.
 *
 * La RPC valida is_admin() al inicio, así que aunque alguien manipule el
 * cliente, no puede crear ni modificar categorías sin ser administrador.
 */
export async function saveCatalog(
  input: CatalogInput,
  catalogId?: string,
): Promise<void> {
  const options = catalogId
    ? { label: 'guardar categoría' }
    : { label: 'crear categoría', attempts: 1 };

  return withRetry(
    async () => {
      const { error } = await requireSupabase().rpc('admin_save_category', {
        p_category_id: catalogId ?? null,
        p_name: input.name,
        p_description: input.description,
        p_is_active: input.status === 'active',
        p_product_ids: input.productIds,
      });
      if (error) throw error;
    },
    options,
  );
}

/**
 * Elimina una categoría por su ID.
 *
 * Gracias a ON DELETE CASCADE en la FK de category_products, los vínculos
 * con productos se eliminan automáticamente. Los productos en sí NO se
 * borran: solo pierden la asociación con esta categoría y siguen visibles
 * en otras categorías o sin categoría.
 *
 * Delete es idempotente: si la categoría ya fue borrada, la operación
 * igual termina sin error en la base. Retry completo seguro.
 *
 * La política RLS categories_admin_manage impide que alguien que no sea
 * admin ejecute este DELETE, aunque la llamada llegue al endpoint.
 */
export async function deleteCatalog(catalogId: string): Promise<void> {
  return withRetry(
    async () => {
      const { error } = await requireSupabase()
        .from('categories')
        .delete()
        .eq('id', catalogId);
      if (error) throw error;
    },
    { label: 'eliminar categoría' },
  );
}