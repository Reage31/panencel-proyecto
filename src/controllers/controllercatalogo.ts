/*
 * Controller de categorías (catálogos)
 *
 * Responsabilidad:
 *   Sostener el estado reactivo de la lista de categorías y exponer las
 *   operaciones de carga, guardado y eliminación a la pantalla. La pantalla
 *   NUNCA habla con Supabase directamente: siempre pasa por aquí.
 *
 * Capas que atraviesa:
 *   Pantalla → useCatalogsController → repositorycatalogos → Supabase
 *
 * Manejo de errores:
 *   Cada operación envuelve su llamada en try/catch y clasifica el error
 *   con classifyError, para que la UI muestre mensajes accionables
 *   ("no hay conexión") en lugar de errores técnicos crudos.
 */
import { useCallback, useEffect, useState } from 'react';
import { Catalog } from '../models/catalogo';
import {
  CatalogInput,
  deleteCatalog,
  listCatalogs,
  saveCatalog,
} from '../repositories/repositorycatalogos';
import { classifyError } from '../supabase/servererrors';
import { isNetworkError } from '../supabase/async';
import { normalizeForCompare } from '../supabase/localerrors';

export function useCatalogsController(enabled: boolean = true) {
  // Lista de categorías que consume la pantalla.
  const [catalogs, setCatalogs] = useState<Catalog[]>([]);

  // Indicador para mostrar un spinner mientras se carga.
  const [loading, setLoading] = useState(true);

  // Mensaje ya clasificado y listo para mostrar al usuario.
  const [error, setError] = useState('');

  /**
   * Carga la lista completa de categorías desde el repositorio.
   *
   * Se ejecuta automáticamente al montar el controller y también manualmente 
   * cuando la pantalla pulsa "Reintentar" o después de guardar o eliminar una categoría.
   */
  const refresh = useCallback(async (): Promise<Catalog[] | null> => {
    if (!enabled) return null;
    setLoading(true);
    setError('');
    try {
      const latest = await listCatalogs();
      setCatalogs(latest);
      return latest;
    } catch (cause) {
      setError(classifyError(cause).message);
      return null;
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  // Carga inicial y cada vez que cambia (login/logout).
  useEffect(() => {
    void refresh();
  }, [refresh]);

  /**
   * Guarda una categoría.
    En caso de que el id exista lo edita; si no lo crea. 
    Después del guardado se refresca la lista completa 
    para reflejar el estado real del servidor
   */
  const save = useCallback(
    async (input: CatalogInput, id?: string) => {
      try {
        await saveCatalog(input, id);
      } catch (cause) {
        // Al crear se hace un solo intento. Si falló por red, la categoría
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
   * Elimina una categoría por su id.
   Los vínculos en category_products se borran los productos no se tocan. Refresca la lista después para reflejar el estado final.
   */
  const remove = useCallback(
    async (id: string) => {
      await deleteCatalog(id);
      await refresh();
    },
    [refresh],
  );

  return { catalogs, loading, error, refresh, save, remove };
}