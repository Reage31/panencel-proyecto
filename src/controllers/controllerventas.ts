/**
 * ─────────────────────────────────────────────────────────────────────────
 * Controller de ventas
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Responsabilidad:
 *   Cargar el resumen del periodo seleccionado y descartar respuestas
 *   atrasadas cuando el administrador cambia de periodo o vuelve a intentar.
 *
 * Capas que atraviesa:
 *   Pantalla → useSalesController → repositoryventas → Supabase o mock
 * ─────────────────────────────────────────────────────────────────────────
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Period } from '../models/periodo';
import {
  SalesPeriodData,
  getSalesByPeriod,
} from '../repositories/repositoryventas';
import { classifyError } from '../supabase/servererrors';

export function useSalesController(period: Period, enabled: boolean = true) {
  const [result, setResult] = useState<{
    period: Period;
    data: SalesPeriodData;
  } | null>(null);
  const [completedPeriod, setCompletedPeriod] = useState<Period | null>(null);
  const [failure, setFailure] = useState<{
    period: Period;
    message: string;
  } | null>(null);
  const requestId = useRef(0);

  const load = useCallback(async (requestedPeriod: Period, id: number) => {
    try {
      const data = await getSalesByPeriod(requestedPeriod);
      if (id === requestId.current) {
        setResult({ period: requestedPeriod, data });
        setFailure(null);
        setCompletedPeriod(requestedPeriod);
      }
    } catch (cause) {
      if (id === requestId.current) {
        setResult(null);
        setFailure({
          period: requestedPeriod,
          message: classifyError(cause).message,
        });
        setCompletedPeriod(requestedPeriod);
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const currentRequestId = ++requestId.current;
    void load(period, currentRequestId);
    return () => {
      requestId.current += 1;
    };
  }, [enabled, load, period]);

  const refresh = useCallback(async () => {
    if (!enabled) return;

    const currentRequestId = ++requestId.current;
    setResult(null);
    setFailure(null);
    setCompletedPeriod(null);
    await load(period, currentRequestId);
  }, [enabled, load, period]);

  const data = enabled && result?.period === period ? result.data : null;
  const error =
    enabled && failure?.period === period ? failure.message : '';
  const loading = enabled && completedPeriod !== period;

  return { data, loading, error, refresh };
}