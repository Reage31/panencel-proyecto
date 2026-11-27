import { Period } from '../models/periodo';
import { salesByPeriod } from '../fixtures/mock';
import { supabase } from '../supabase/client';
import { withRetry } from '../supabase/async';

export interface SalesProduct {
  id: string;
  name: string;
  units: number;
  total: number;
}

export interface SalesPeriodData {
  collected: number;
  deltaPercent: number | null;
  deltaLabel: string;
  paidOrders: number;
  averageTicket: number;
  pendingOrders: number;
  pendingTotal: number;
  topProducts: SalesProduct[];
  source: 'mock' | 'supabase';
}

interface DateRange {
  startDate: string;
  endDate: string;
  previousStartDate: string;
  previousEndDate: string;
  deltaLabel: string;
}

interface SummaryTotals {
  collected: number;
  paidOrders: number;
  pendingOrders: number;
  pendingTotal: number;
}

interface SalesItemRow {
  product_id: string | null;
  product_name: string;
  unit_price: number;
  quantity: number;
  line_total: number | null;
}

const TIME_ZONE = 'America/Tijuana';
const PAGE_SIZE = 500;
const ORDER_ID_CHUNK_SIZE = 100;
const useMockData = process.env.EXPO_PUBLIC_USE_SALES_MOCK === 'true';

const tijuanaDateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function getPart(
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): string {
  const value = parts.find((part) => part.type === type)?.value;
  if (!value) throw new Error(`No se pudo calcular la fecha de ventas (${type}).`);
  return value;
}

function toDateString(parts: Intl.DateTimeFormatPart[]): string {
  return `${getPart(parts, 'year')}-${getPart(parts, 'month')}-${getPart(parts, 'day')}`;
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
}

function daysBetween(start: string, end: string): number {
  const startTime = Date.parse(`${start}T00:00:00Z`);
  const endTime = Date.parse(`${end}T00:00:00Z`);
  return (endTime - startTime) / 86400000;
}

function getTijuanaMidnightIso(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const targetWallClock = Date.UTC(year, month - 1, day);
  let timestamp = targetWallClock;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = tijuanaDateTimeFormatter.formatToParts(new Date(timestamp));
    const representedWallClock = Date.UTC(
      Number(getPart(parts, 'year')),
      Number(getPart(parts, 'month')) - 1,
      Number(getPart(parts, 'day')),
      Number(getPart(parts, 'hour')),
      Number(getPart(parts, 'minute')),
      Number(getPart(parts, 'second')),
    );
    const adjustment = targetWallClock - representedWallClock;
    timestamp += adjustment;
    if (adjustment === 0) break;
  }

  return new Date(timestamp).toISOString();
}

function getDateRange(period: Period, now = new Date()): DateRange {
  const today = toDateString(tijuanaDateTimeFormatter.formatToParts(now));
  const tomorrow = addDays(today, 1);

  if (period === 'today') {
    return {
      startDate: today,
      endDate: tomorrow,
      previousStartDate: addDays(today, -1),
      previousEndDate: today,
      deltaLabel: 'ayer',
    };
  }

  if (period === 'week') {
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    const startDate = addDays(today, -((weekday + 6) % 7));
    const elapsedDays = daysBetween(startDate, tomorrow);
    const previousStartDate = addDays(startDate, -7);

    return {
      startDate,
      endDate: tomorrow,
      previousStartDate,
      previousEndDate: addDays(previousStartDate, elapsedDays),
      deltaLabel: 'la semana pasada',
    };
  }

  const startDate = `${today.slice(0, 7)}-01`;
  const [year, month] = startDate.split('-').map(Number);
  const previousMonth = new Date(Date.UTC(year, month - 2, 1));
  const previousStartDate = previousMonth.toISOString().slice(0, 10);
  const previousMonthDays = new Date(
    Date.UTC(previousMonth.getUTCFullYear(), previousMonth.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const elapsedDays = Math.min(Number(today.slice(8, 10)), previousMonthDays);

  return {
    startDate,
    endDate: tomorrow,
    previousStartDate,
    previousEndDate: addDays(previousStartDate, elapsedDays),
    deltaLabel: 'el mes pasado',
  };
}

function summarize(
  rows: {
    collected_amount: number | null;
    paid_orders: number | null;
    pending_orders: number | null;
    pending_amount: number | null;
  }[],
): SummaryTotals {
  return rows.reduce(
    (totals, row) => ({
      collected: totals.collected + Number(row.collected_amount ?? 0),
      paidOrders: totals.paidOrders + Number(row.paid_orders ?? 0),
      pendingOrders: totals.pendingOrders + Number(row.pending_orders ?? 0),
      pendingTotal: totals.pendingTotal + Number(row.pending_amount ?? 0),
    }),
    { collected: 0, paidOrders: 0, pendingOrders: 0, pendingTotal: 0 },
  );
}

async function fetchAllPages<T>(
  loadPage: (from: number, to: number) => Promise<T[]>,
): Promise<T[]> {
  const rows: T[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const page = await loadPage(from, from + PAGE_SIZE - 1);
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

async function getSummaryRows(
  client: NonNullable<typeof supabase>,
  startDate: string,
  endDate: string,
) {
  return withRetry(
    async () => {
      const { data, error } = await client
        .from('admin_sales_summary_by_day')
        .select(
          'collected_amount, paid_orders, pending_orders, pending_amount',
        )
        .gte('sales_date', startDate)
        .lt('sales_date', endDate);

      if (error) throw error;
      return data ?? [];
    },
    { label: 'cargar resumen de ventas' },
  );
}

async function getPaidOrderIds(
  client: NonNullable<typeof supabase>,
  startDate: string,
  endDate: string,
): Promise<string[]> {
  const rows = await fetchAllPages((from, to) =>
    withRetry(
      async () => {
        const { data, error } = await client
          .from('orders')
          .select('id')
          .eq('payment_status', 'paid')
          .gte('paid_at', getTijuanaMidnightIso(startDate))
          .lt('paid_at', getTijuanaMidnightIso(endDate))
          .order('paid_at', { ascending: true })
          .range(from, to);

        if (error) throw error;
        return data ?? [];
      },
      { label: 'buscar pedidos cobrados' },
    ),
  );

  return rows.map((row) => row.id);
}

async function getSalesItems(
  client: NonNullable<typeof supabase>,
  orderIds: string[],
): Promise<SalesItemRow[]> {
  const rows: SalesItemRow[] = [];

  for (
    let index = 0;
    index < orderIds.length;
    index += ORDER_ID_CHUNK_SIZE
  ) {
    const orderIdChunk = orderIds.slice(index, index + ORDER_ID_CHUNK_SIZE);
    const chunkRows = await fetchAllPages((from, to) =>
      withRetry(
        async () => {
          const { data, error } = await client
            .from('order_items')
            .select('product_id, product_name, unit_price, quantity, line_total')
            .in('order_id', orderIdChunk)
            .range(from, to);

          if (error) throw error;
          return data ?? [];
        },
        { label: 'cargar productos vendidos' },
      ),
    );
    rows.push(...chunkRows);
  }

  return rows;
}

function summarizeProducts(rows: SalesItemRow[]): SalesProduct[] {
  const products = new Map<string, SalesProduct>();

  for (const row of rows) {
    const id = row.product_id ?? `deleted:${row.product_name}`;
    const product = products.get(id) ?? {
      id,
      name: row.product_name,
      units: 0,
      total: 0,
    };
    product.units += row.quantity;
    product.total += Number(row.line_total ?? row.unit_price * row.quantity);
    products.set(id, product);
  }

  return [...products.values()]
    .sort(
      (left, right) =>
        right.units - left.units ||
        right.total - left.total ||
        left.name.localeCompare(right.name),
    )
    .slice(0, 5);
}

function getDeltaPercent(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 100);
}

/**
 * Usa datos reales cuando Supabase está configurado. El mock puede activarse
 * con EXPO_PUBLIC_USE_SALES_MOCK=true para probar la pantalla sin alterar la BD.
 */
export async function getSalesByPeriod(
  period: Period,
): Promise<SalesPeriodData> {
  if (!supabase || useMockData) {
    return { ...salesByPeriod[period], source: 'mock' };
  }

  const range = getDateRange(period);
  const [currentRows, previousRows, currentOrderIds] = await Promise.all([
    getSummaryRows(supabase, range.startDate, range.endDate),
    getSummaryRows(
      supabase,
      range.previousStartDate,
      range.previousEndDate,
    ),
    getPaidOrderIds(
      supabase,
      range.startDate,
      range.endDate,
    ),
  ]);
  const current = summarize(currentRows);
  const previous = summarize(previousRows);
  const itemRows = await getSalesItems(supabase, currentOrderIds);

  return {
    collected: current.collected,
    deltaPercent: getDeltaPercent(current.collected, previous.collected),
    deltaLabel: range.deltaLabel,
    paidOrders: current.paidOrders,
    averageTicket:
      current.paidOrders > 0 ? current.collected / current.paidOrders : 0,
    pendingOrders: current.pendingOrders,
    pendingTotal: current.pendingTotal,
    topProducts: summarizeProducts(itemRows),
    source: 'supabase',
  };
}
