export type AdvisoryStatus = 'ok' | 'warning' | 'danger';

export interface RealMonthBlock {
  income?: number;
  spent?: number;
  remaining?: number;
}

/**
 * Advisory status for this month's real performance (GET /summary month block).
 * Returns null when the response has no usable real-month data.
 */
export function computeRealMonthAdvisory(month: RealMonthBlock | null | undefined): AdvisoryStatus | null {
  if (!month || typeof month !== 'object') return null;
  const income = Number(month.income);
  const spent = Number(month.spent);
  if (!Number.isFinite(income) || !Number.isFinite(spent)) return null;
  if (spent > income) return 'danger';
  if (income > 0 && spent / income > 0.8) return 'warning';
  return 'ok';
}
