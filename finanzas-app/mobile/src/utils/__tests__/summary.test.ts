import { toMonthlySummary } from '../summary';

// Shape returned by GET /summary (backend SummaryService.getSummary).
const rawSummary = {
  budget: { totalIncome: 1000, totalExpenses: 600, available: 400, savingsTarget: 100, advisory: 'ok' },
  emergencyFund: { target: 3000, current: 750, monthsCovered: 1.5 },
  localCurrency: 'CUP',
};

describe('toMonthlySummary', () => {
  it('maps the nested backend payload to the flat dashboard shape', () => {
    expect(toMonthlySummary(rawSummary)).toMatchObject({
      totalIngresos: 1000,
      totalGastos: 600,
      balance: 400,
      emergencyFund: 750,
      savingsRate: 40,
      currency: 'CUP',
    });
  });

  it('coerces numeric strings and leaves savingsRate undefined without income', () => {
    const result = toMonthlySummary({
      budget: { totalIncome: '0', totalExpenses: '25.5', available: '-25.5' },
    });
    expect(result.totalGastos).toBe(25.5);
    expect(result.balance).toBe(-25.5);
    expect(result.savingsRate).toBeUndefined();
    expect(result.emergencyFund).toBe(0);
  });

  it('does not throw on an empty payload', () => {
    expect(toMonthlySummary({})).toMatchObject({ totalIngresos: 0, totalGastos: 0, balance: 0 });
  });
});

describe('toMonthlySummary — real month block', () => {
  const withMonth = {
    budget: { totalIncome: 1000, totalExpenses: 600, available: 400 },
    month: { income: 1000, spent: 0, remaining: 1000 },
    localCurrency: 'USD',
  };

  it('maps the additive month block independently from budget totals', () => {
    const result = toMonthlySummary(withMonth);
    expect(result).toMatchObject({
      totalIngresos: 1000,
      totalGastos: 600,
      balance: 400,
      monthIncome: 1000,
      monthSpent: 0,
      monthRemaining: 1000,
    });
  });

  it('maps a negative remaining month', () => {
    const result = toMonthlySummary({
      budget: { totalIncome: 1000, totalExpenses: 600, available: 400 },
      month: { income: 1000, spent: 1250, remaining: -250 },
    });
    expect(result.monthRemaining).toBe(-250);
    expect(result.monthSpent).toBe(1250);
  });

  it('reports the month and year in Havana, not UTC (S3)', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-01T02:00:00Z'));
    try {
      // 22:00 on Oct 31 in Havana; UTC already says November.
      expect(toMonthlySummary({ budget: {} })).toMatchObject({ month: 10, year: 2026 });
    } finally {
      jest.useRealTimers();
    }
  });


  it('computes savingsRate from the real month block when available (S10)', () => {
    const result = toMonthlySummary({
      budget: { totalIncome: 1000, totalExpenses: 600, available: 400 },
      month: { income: 1000, spent: 250, remaining: 750 },
    });
    expect(result.savingsRate).toBe(75);
  });

  it('leaves month fields undefined when the backend block is absent (fallback)', () => {
    const result = toMonthlySummary({
      budget: { totalIncome: 1000, totalExpenses: 600, available: 400 },
    });
    expect(result.monthRemaining).toBeUndefined();
    expect(result.monthSpent).toBeUndefined();
    expect(result.monthIncome).toBeUndefined();
    expect(result.balance).toBe(400);
  });
});
