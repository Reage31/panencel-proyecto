import React, { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { colors } from '../theme';

/** Hora local corta, por ejemplo "10:35 p. m.". */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
}

/** Tiempo restante como "2:05" (minutos:segundos) o "1 h 12 min". */
export function formatRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours} h ${minutes} min`;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Devuelve la hora actual y se actualiza cada segundo mientras `active`
 * sea true. Si se pasa `until`, deja de actualizarse al llegar a esa hora.
 * Sirve para cuentas regresivas.
 */
export function useNow(active: boolean, until?: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (until !== undefined && current >= until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [active, until]);
  return now;
}

interface Props {
  /** Fecha límite en formato ISO (viene del servidor). */
  deadline: string;
  /** Texto antes de la hora, por ejemplo "Recógelo antes de las". */
  label: string;
  /** Texto cuando ya venció, por ejemplo "Venció a las". */
  expiredLabel?: string;
}

/**
 * Muestra "Recógelo antes de las 10:35 p. m. · quedan 2:05" y cuenta hacia
 * atrás cada segundo. Se pone en rojo en el último minuto.
 */
export function ExpiryCountdown({ deadline, label, expiredLabel = 'Venció a las' }: Props) {
  const target = new Date(deadline).getTime();
  const now = useNow(Number.isFinite(target), target);
  if (!Number.isFinite(target)) return null;

  const remaining = target - now;
  if (remaining <= 0) {
    return <Text style={[styles.text, styles.urgent]}>{`${expiredLabel} ${formatTime(deadline)}`}</Text>;
  }
  return (
    <Text style={[styles.text, remaining <= 60000 && styles.urgent]}>
      {`${label} ${formatTime(deadline)} · quedan ${formatRemaining(remaining)}`}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: { color: colors.text, fontWeight: '700' },
  urgent: { color: colors.danger },
});
