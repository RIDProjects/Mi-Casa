import { ANT_THRESHOLD, buildAntExpensesTrend, summarizeAntTransactions } from '../analytics';

describe('analytics hormiga data (S10)', () => {
  const months = Array.from({ length: 12 }, (_, i) => ({ year: 2026, month: i + 1 }));
  const names = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  it('shows 0 for the current month when real hormiga spend is 0 (no 15% estimate)', () => {
    const data = buildAntExpensesTrend(months, [], names);
    expect(data[data.length - 1].Hormiga).toBe(0);
  });

  it('sums only real current-month gasto movements at or below the threshold', () => {
    const tx = [
      { tipo: 'gasto', monto: ANT_THRESHOLD },
      { tipo: 'gasto', monto: 200 },
      { tipo: 'gasto', monto: ANT_THRESHOLD + 1 },
      { tipo: 'ingreso_fijo', monto: 100 },
    ];
    const data = buildAntExpensesTrend(months, tx, names);
    expect(data[data.length - 1].Hormiga).toBe(700);
    expect(summarizeAntTransactions(tx)).toEqual({ total: 700, count: 2 });
  });

  it('does not fabricate hormiga values for past months without real data', () => {
    const data = buildAntExpensesTrend(months, [{ tipo: 'gasto', monto: 100 }], names);
    expect(data.slice(0, -1).every((d) => d.Hormiga == null)).toBe(true);
    expect(data[data.length - 1].Hormiga).toBe(100);
  });
});
