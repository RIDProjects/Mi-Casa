import { SummaryService } from './summary.service';

/**
 * S10: the health score's savings rate (and overspend) describe the real
 * current month (same rule as GET /summary month block), not the planned
 * budget surplus (`budget.summary.available`). The emergency-fund component
 * keeps the planned monthly-expenses baseline but labels it as planned.
 */
describe('SummaryService.getHealthScore — real month performance (S10)', () => {
  const HOUSE = 'house-1';

  beforeEach(() => {
    // 2026-11-15 10:00 in Havana.
    jest.useFakeTimers().setSystemTime(new Date('2026-11-15T15:00:00Z'));
  });

  afterEach(() => jest.useRealTimers());

  function build(opts: {
    income?: number;
    plannedExpenses?: number;
    plannedAvailable?: number;
    transactions?: any[];
    householdSpending?: number;
    debtPaid?: number;
    efBalance?: number;
  } = {}) {
    const budgetService = {
      findByHouse: jest.fn().mockResolvedValue([
        {
          id: 'b1',
          categories: [],
          summary: {
            totalMonthlyIncome: opts.income ?? 1000,
            totalMonthlyExpenses: opts.plannedExpenses ?? 200,
            available: opts.plannedAvailable ?? 800,
            savingsTargetAmount: 0,
            advisory: 'ok',
          },
        },
      ]),
    } as any;
    const debtsService = {
      sumPaidForMonth: jest.fn().mockResolvedValue(opts.debtPaid ?? 0),
    } as any;
    const creditCardsService = { findByHouse: jest.fn().mockResolvedValue([]) } as any;
    const loansService = { findByHouse: jest.fn().mockResolvedValue([]) } as any;
    const emergencyFundService = {
      getLatest: jest.fn().mockResolvedValue(
        opts.efBalance != null ? { currentBalance: opts.efBalance } : null,
      ),
    } as any;
    const transactionsService = {
      findByMonth: jest.fn().mockResolvedValue(opts.transactions ?? []),
    } as any;
    const householdExpensesService = {
      sumLocalSpendingForMonth: jest.fn().mockResolvedValue(opts.householdSpending ?? 0),
    } as any;
    const investmentsService = { findAll: jest.fn().mockResolvedValue([]) } as any;

    const service = new SummaryService(
      budgetService,
      debtsService,
      creditCardsService,
      loansService,
      {} as any,
      {} as any,
      emergencyFundService,
      {} as any,
      transactionsService,
      investmentsService,
      {} as any,
      householdExpensesService,
      { sumConfirmedForMonth: jest.fn().mockResolvedValue(0) } as any,
    );
    return { service, transactionsService, householdExpensesService, debtsService };
  }

  it('scores savings from real month income and spent, not the planned available surplus', async () => {
    // Plan: 1000 - 200 = 800 available => 80% planned savings (would give 25 pts).
    // Real: 1000 - 950 = 50 => 5% real savings (5 pts, "mejorar").
    const { service, transactionsService, householdExpensesService, debtsService } = build({
      income: 1000,
      plannedExpenses: 200,
      plannedAvailable: 800,
      transactions: [{ tipo: 'gasto', fecha: '2026-11-03', monto: 900 }],
      householdSpending: 50,
    });

    const result = await service.getHealthScore(HOUSE);

    expect(transactionsService.findByMonth).toHaveBeenCalledWith(HOUSE, 2026, 11);
    expect(householdExpensesService.sumLocalSpendingForMonth).toHaveBeenCalledWith(HOUSE, '2026-11');
    expect(debtsService.sumPaidForMonth).toHaveBeenCalledWith(HOUSE, '2026-11');
    expect(result.breakdown.savings.points).toBe(5);
    expect(result.breakdown.savings.status).toBe('mejorar');
  });

  it('gives zero savings points when real spending overspends the month income, even with a positive planned surplus', async () => {
    const { service } = build({
      income: 1000,
      plannedExpenses: 200,
      plannedAvailable: 800,
      transactions: [{ tipo: 'gasto', fecha: '2026-11-03', monto: 1200 }],
    });

    const result = await service.getHealthScore(HOUSE);

    expect(result.breakdown.savings.points).toBe(0);
  });

  it('does not penalize when the plan is tight but real spending is low', async () => {
    // Plan: 1000 - 950 = 50 available (planned 5% => 5 pts).
    // Real: 1000 - 100 = 900 => 90% real savings (25 pts).
    const { service } = build({
      income: 1000,
      plannedExpenses: 950,
      plannedAvailable: 50,
      transactions: [{ tipo: 'gasto', fecha: '2026-11-03', monto: 100 }],
    });

    const result = await service.getHealthScore(HOUSE);

    expect(result.breakdown.savings.points).toBe(25);
    expect(result.breakdown.savings.status).toBe('excelente');
  });

  it('keeps the emergency-fund planned baseline but labels it as a plan baseline', async () => {
    const { service } = build({
      income: 1000,
      plannedExpenses: 500,
      transactions: [{ tipo: 'gasto', fecha: '2026-11-03', monto: 100 }],
      efBalance: 3000, // 6 planned months => 25 pts
    });

    const result = await service.getHealthScore(HOUSE);

    expect(result.breakdown.emergencyFund.points).toBe(25);
    expect(result.breakdown.emergencyFund.label.toLowerCase()).toContain('plan');
  });
});
