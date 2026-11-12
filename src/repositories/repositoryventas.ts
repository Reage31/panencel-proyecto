/**
 * ─────────────────────────────────────────────────────────────────────────
 * Repositorio de ventas
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Devolver el resumen de ventas para un periodo (hoy, semana, mes) al
 *   controller, que a su vez lo entrega a SalesSummaryScreen.
 *
 * ESTADO ACTUAL: TEMPORAL
 *   Por ahora lee de fixtures/mock.ts en memoria. Cuando el proyecto pase
 *   a producción, esta función consultará las vistas reales de Supabase:
 *   - admin_sales_summary_by_day: cobros y pendientes por día.
 *   - admin_top_products: productos más vendidos del periodo.
 *
 *   La firma pública (getSalesByPeriod(period) → Promise<SalesPeriodData>)
 *   se mantendrá igual para que ni el controller ni la pantalla necesiten
 *   cambios cuando se migre a Supabase. Solo cambia el origen detrás.
 *
 * Por qué no usa withRetry:
 *   La lectura del fixture es sincrónica en memoria, sin red de por medio.
 *   Cuando se migre a Supabase, la función se envolverá en withRetry igual
 *   que los demás repositorios.
 * ─────────────────────────────────────────────────────────────────────────
 */
import { Period } from '../models/periodo';
import { salesByPeriod } from '../fixtures/mock';

export interface SalesProduct {
  id: string;
  name: string;
  units: number;
  total: number;
}

export interface SalesPeriodData {
  collected: number;
  deltaPercent: number;
  deltaLabel: string;
  paidOrders: number;
  averageTicket: number;
  pendingOrders: number;
  pendingTotal: number;
  topProducts: SalesProduct[];
}

/**
 * Devuelve el resumen de ventas para el periodo indicado.
 *
 * El campo collected representa solo pedidos pagados. Los pedidos en estado
 * pending se reportan aparte (pendingOrders, pendingTotal) y no se suman al
 * total cobrado. Esa distinción es intencional: el resumen muestra "ventas
 * cobradas" y "por cobrar" por separado, no un gran total que mezcle ambos.
 *
 * El campo deltaPercent indica la variación porcentual respecto al periodo
 * anterior (ayer, semana pasada, mes pasado), calculado del lado del
 * fixture hoy y del lado de la vista de Supabase cuando se migre.
 *
 * Nota sobre tipos duplicados:
 *   El fixture en fixtures/mock.ts define su propia interfaz SalesPeriod
 *   con la misma forma que SalesPeriodData, pero separada. Es intencional
 *   para evitar un ciclo de imports: el repositorio importa el fixture, y
 *   si el fixture importara SalesPeriodData del repositorio, tendríamos un
 *   ciclo fixture → repository → fixture. TypeScript lo permite pero es
 *   frágil. Mantener dos interfaces con la misma forma es el patrón limpio
 *   en este caso.
 */
export async function getSalesByPeriod(
  period: Period,
): Promise<SalesPeriodData> {
  return salesByPeriod[period];
}