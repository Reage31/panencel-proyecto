/**
 * ─────────────────────────────────────────────────────────────────────────
 * Controller de ventas
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Recibir el periodo seleccionado por la pantalla (hoy, semana, mes) y
 *   devolver el resumen de ventas correspondiente. Cuando el proyecto pase
 *   a producción, el repositorio consultará las vistas reales de Supabase
 *   (admin_sales_summary_by_day + admin_top_products) y este controller
 *   no necesitará cambios: solo cambiará el origen de los datos detrás.
 *
 * Capas que atraviesa:
 *   Pantalla → useSalesController → repositoryventas → (fixture | Supabase)
 * ─────────────────────────────────────────────────────────────────────────
 */
import { useCallback, useEffect, useState } from 'react';
import { Period } from '../models/periodo';
import {
  SalesPeriodData,
  getSalesByPeriod,
} from '../repositories/repositoryventas';
import { classifyError } from '../supabase/servererrors';

export function useSalesController(period: Period, enabled: boolean = true) {
  // Resumen de ventas del periodo actual. null mientras carga la primera vez.
  const [data, setData] = useState<SalesPeriodData | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  /**
   * Carga el resumen del periodo actual.
   *
   * `period` está en las dependencias del useCallback, así que cada vez
   * que la pantalla cambia el periodo (Hoy → Semana → Mes), este callback
   * se recrea y el useEffect de abajo dispara un refresh automático.
   */
  const refresh = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError('');
    try {
      setData(await getSalesByPeriod(period));
    } catch (cause) {
      setError(classifyError(cause).message);
    } finally {
      setLoading(false);
    }
  }, [period, enabled]);

  // Se ejecuta al montar y cada vez que cambia el periodo o `enabled`.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { data, loading, error, refresh };
}