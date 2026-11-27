import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ScreenContainer } from '../../components/ScreenContainer';
import { colors, fontSize, radius, spacing } from '../../theme';
import { Period } from '../../models/periodo';
import { SalesPeriodData } from '../../repositories/repositoryventas';

const currencyFormatter = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
});

const formatMXN = (value: number) => currencyFormatter.format(value);

const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: 'Hoy' },
  { key: 'week', label: 'Semana' },
  { key: 'month', label: 'Mes' },
];

interface Props {
  data: SalesPeriodData | null;
  loading: boolean;
  error: string;
  period: Period;
  onPeriodChange: (period: Period) => void;
  onRetry: () => void;
  onBackToPanel: () => void;
}

export function SalesSummaryScreen({
  data,
  loading,
  error,
  period,
  onPeriodChange,
  onRetry,
  onBackToPanel,
}: Props) {
  return (
    <ScreenContainer
      title="Resumen de ventas"
      subtitle="Así va tu panadería."
      footer={<PrimaryButton label="Volver al panel" onPress={onBackToPanel} />}
    >
      {/* Selector de periodo */}
      <View style={styles.segment}>
        {PERIODS.map(({ key, label }) => {
          const selected = key === period;
          return (
            <Pressable
              key={key}
              onPress={() => onPeriodChange(key)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              style={[styles.segmentItem, selected && styles.segmentItemActive]}
            >
              <Text
                style={[
                  styles.segmentText,
                  selected && styles.segmentTextActive,
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {data?.source === 'mock' ? (
        <Text style={styles.mockNotice}>
          Datos de demostración. La base de datos no fue consultada.
        </Text>
      ) : null}

      {loading ? <Text style={styles.empty}>Cargando ventas…</Text> : null}

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.error}>{error}</Text>
          <PrimaryButton label="Reintentar" onPress={onRetry} />
        </View>
      ) : null}

      {data ? (
        <>
          {/* Ventas cobradas */}
          <View style={styles.hero}>
            <Text style={styles.heroLabel}>Ventas cobradas · MXN</Text>
            <Text style={styles.heroValue}>{formatMXN(data.collected)}</Text>
            <Text style={styles.heroDelta}>
              {data.deltaPercent === null
                ? `Sin ventas en ${data.deltaLabel}`
                : data.deltaPercent === 0
                  ? `Sin cambio respecto a ${data.deltaLabel}`
                  : `${Math.abs(data.deltaPercent)}% ${
                      data.deltaPercent > 0 ? 'más' : 'menos'
                    } que ${data.deltaLabel}`}
            </Text>
          </View>

          {/* Pedidos y ticket */}
          <View style={styles.row}>
            <View style={[styles.card, styles.flex]}>
              <Text style={styles.cardLabel}>Pedidos cobrados</Text>
              <Text style={styles.cardValue}>{data.paidOrders}</Text>
            </View>
            <View style={[styles.card, styles.flex]}>
              <Text style={styles.cardLabel}>Ticket promedio</Text>
              <Text style={styles.cardValue}>
                {formatMXN(data.averageTicket)}
              </Text>
            </View>
          </View>

          {/* Pendientes */}
          <View style={styles.pending}>
            <Text style={styles.pendingText}>
              {data.pendingOrders} pedidos por cobrar
            </Text>
            <Text style={styles.pendingText}>
              {formatMXN(data.pendingTotal)}
            </Text>
          </View>

          {/* Más vendidos */}
          <Text style={styles.sectionTitle}>Productos más vendidos</Text>
          <View style={styles.listCard}>
            {data.topProducts.length > 0 ? (
              data.topProducts.map((p) => (
                <View key={p.id} style={styles.productRow}>
                  <View>
                    <Text style={styles.productName}>{p.name}</Text>
                    <Text style={styles.productUnits}>{p.units} unidades</Text>
                  </View>
                  <Text style={styles.productTotal}>{formatMXN(p.total)}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.productUnits}>
                No hay productos vendidos en este periodo.
              </Text>
            )}
          </View>

          <Text style={styles.footnote}>
            Las ventas incluyen solo pedidos cobrados. Los pendientes no se
            suman al total.
          </Text>
        </>
      ) : null}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md },

  segment: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.lg,
    padding: 4,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: spacing.md,
    alignItems: 'center',
    borderRadius: radius.md,
  },
  segmentItemActive: { backgroundColor: colors.dark },
  segmentText: {
    fontSize: fontSize.md,
    fontWeight: '700',
    color: colors.text,
  },
  segmentTextActive: { color: colors.onDark },
  mockNotice: {
    marginTop: spacing.md,
    color: colors.textMuted,
    fontSize: fontSize.xs,
    textAlign: 'center',
  },

  hero: {
    marginTop: spacing.lg,
    backgroundColor: colors.dark,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  heroLabel: { color: colors.onDark, fontSize: fontSize.sm, fontWeight: '700' },
  heroValue: {
    color: colors.onDark,
    fontSize: fontSize.hero,
    fontWeight: '800',
    marginVertical: spacing.sm,
  },
  heroDelta: { color: colors.onDark, fontSize: fontSize.xs, fontWeight: '700' },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  cardLabel: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.textMuted,
  },
  cardValue: {
    marginTop: spacing.sm,
    fontSize: fontSize.xl,
    fontWeight: '800',
    color: colors.text,
  },

  pending: {
    marginTop: spacing.md,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  pendingText: { fontSize: fontSize.sm, fontWeight: '800', color: colors.text },

  sectionTitle: {
    marginTop: spacing.xl,
    marginBottom: spacing.md,
    fontSize: fontSize.lg,
    fontWeight: '800',
    color: colors.text,
  },
  listCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  productRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  productName: { fontSize: fontSize.md, fontWeight: '800', color: colors.text },
  productUnits: {
    marginTop: 2,
    fontSize: fontSize.xs,
    color: colors.textMuted,
  },
  productTotal: { fontSize: fontSize.md, fontWeight: '800', color: colors.text },

  footnote: {
    marginTop: spacing.lg,
    fontSize: fontSize.sm,
    lineHeight: 19,
    color: colors.textMuted,
  },

  empty: {
    marginTop: spacing.xl,
    textAlign: 'center',
    color: colors.textMuted,
    fontSize: fontSize.md,
  },
  errorBox: {
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: '#FDECEA',
    gap: spacing.sm,
  },
  error: { color: '#B71C1C', fontWeight: '600' },
});