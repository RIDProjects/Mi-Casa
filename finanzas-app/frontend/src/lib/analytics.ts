export const ANT_THRESHOLD = 500;

export interface AntSummary {
  total: number;
  count: number;
}

/** Real "gastos hormiga" of one month: `gasto` movements at or below the threshold. */
export function summarizeAntTransactions(txs: any[] | null | undefined, threshold = ANT_THRESHOLD): AntSummary {
  const rows = Array.isArray(txs)
    ? txs.filter((t: any) => t?.tipo === 'gasto' && Number(t.monto) <= threshold)
    : [];
  return {
    total: rows.reduce((s: number, t: any) => s + Number(t.monto), 0),
    count: rows.length,
  };
}

export interface AntTrendPoint {
  name: string;
  /** Real value for the latest (fetched) month; null when there is no real data for that month. */
  Hormiga: number | null;
}

/**
 * Trend of real "gastos hormiga" for the last 12 months. Only the latest month
 * has its full transaction list loaded here, so only that point carries a real
 * value (0 included); older months stay null instead of being estimated.
 */
export function buildAntExpensesTrend(
  last12Months: { year: number; month: number }[],
  currentTxData: any[] | null | undefined,
  monthNames: string[],
  threshold = ANT_THRESHOLD,
): AntTrendPoint[] {
  const { total } = summarizeAntTransactions(currentTxData, threshold);
  const latestIndex = last12Months.length - 1;
  return last12Months.map((m, i) => ({
    name: monthNames[m.month - 1].slice(0, 3),
    Hormiga: i === latestIndex ? total : null,
  }));
}
