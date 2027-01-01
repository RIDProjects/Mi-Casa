import { SummaryService } from './summary.service';
import { TransactionsService } from '../transactions/transactions.service';

/**
 * Additive `month` block on GET /summary: real money left this month in the
 * house local currency = budget monthly income − real spending of the current
 * month (gasto movements + household Compras/Salidas + debt payments/abonos).
 */
describe('SummaryService.getSummary — real money left this month', () => {
  const HOUSE = 'house-1';

  beforeEach(() => {
    // 2026-11-15 10:00 in Havana (America/Havana).
    jest.useFakeTimers().setSystemTime(new Date('2026-11-15T15:00:00Z'));
  });

  afterEach(() => jest.useRealTimers());

  function build(opts: {
    income?: number;
    transactions?: any[];
    householdSpending?: number;
    householdSalidas?: number;
    debtPaid?: number;
    /** Confirmed installment reminders of the month (cuotas, loans, card minimums). */
    reminders?: number;
  } = {}) {
    const budgetService = {
      findByHouse: jest.fn().mockResolvedValue([
        {
          id: 'b1',
          categories: [],
          summary: {
            totalMonthlyIncome: opts.income ?? 10000,
            totalMonthlyExpenses: 6000,
            available: 4000,
            savingsTargetAmount: 0,
            advisory: 'ok',
          },
        },
      ]),
    } as any;
    const debtsService = {
      getSummary: jest.fn().mockResolvedValue({ totalIOwe: 0, activeDebts: 0 }),
      sumPaidForMonth: jest.fn().mockResolvedValue(opts.debtPaid ?? 0),
    } as any;
    const creditCardsService = { findByHouse: jest.fn().mockResolvedValue([]) } as any;
    const loansService = { findByHouse: jest.fn().mockResolvedValue([]) } as any;
    const savingsGoalsService = { findByHouse: jest.fn().mockResolvedValue([]) } as any;
    const netWorthService = {
      getNetWorthSummary: jest.fn().mockResolvedValue({ netWorth: 0, totalAssets: 0, totalDebts: 0 }),
    } as any;
    const emergencyFundService = {
      findAll: jest.fn().mockResolvedValue([]),
      getLatest: jest.fn().mockResolvedValue(null),
    } as any;
    const cuotasService = {
      getMonthlyCommitment: jest.fn().mockResolvedValue({}),
    } as any;
    const transactionsService = {
      findByMonth: jest.fn().mockResolvedValue(opts.transactions ?? []),
    } as any;
    const investmentsService = { findAll: jest.fn().mockResolvedValue([]) } as any;
    const houseCurrenciesService = {
      getLocalCurrency: jest.fn().mockResolvedValue({ currencyCode: 'CUP', symbol: '$' }),
      getRates: jest.fn().mockResolvedValue({ CUP: 1, USD: 380 }),
    } as any;
    const householdExpensesService = {
      sumLocalForMonth: jest.fn().mockResolvedValue(opts.householdSalidas ?? 0),
      sumLocalSpendingForMonth: jest.fn().mockResolvedValue(opts.householdSpending ?? 0),
    } as any;
    const installmentRemindersService = {
      sumConfirmedForMonth: jest.fn().mockResolvedValue(opts.reminders ?? 0),
    } as any;

    const service = new SummaryService(
      budgetService,
      debtsService,
      creditCardsService,
      loansService,
      savingsGoalsService,
      netWorthService,
      emergencyFundService,
      cuotasService,
      transactionsService,
      investmentsService,
      houseCurrenciesService,
      householdExpensesService,
      installmentRemindersService,
    );

    return { service, transactionsService, householdExpensesService, debtsService, installmentRemindersService };
  }

  it('S3: with zero real spending, remaining equals the budget monthly income', async () => {
    const { service, transactionsService, householdExpensesService, debtsService } = build({ income: 10000 });

    const r: any = await service.getSummary(HOUSE);

    expect(transactionsService.findByMonth).toHaveBeenCalledWith(HOUSE, 2026, 11);
    expect(householdExpensesService.sumLocalSpendingForMonth).toHaveBeenCalledWith(HOUSE, '2026-11');
    expect(debtsService.sumPaidForMonth).toHaveBeenCalledWith(HOUSE, '2026-11');
    expect(r.month).toEqual({ income: 10000, spent: 0, remaining: 10000 });
  });

  it('S4: a gasto movement, a household expense and a debt payment each lower remaining by their local amount', async () => {
    const { service } = build({
      income: 10000,
      transactions: [
        { tipo: 'gasto', fecha: '2026-11-03', monto: 1200 },
        // Income movements are not spending.
        { tipo: 'ingreso_fijo', fecha: '2026-11-01', monto: 5000 },
        { tipo: 'ingreso_variable', fecha: '2026-11-02', monto: 300 },
      ],
      householdSpending: 800,
      debtPaid: 450,
    });

    const r: any = await service.getSummary(HOUSE);

    expect(r.month).toEqual({ income: 10000, spent: 2450, remaining: 7550 });
  });

  it('S5: a movement from the previous month is ignored', async () => {
    const { service } = build({
      income: 10000,
      // Even if a row from another month leaks in, only the current month counts.
      transactions: [
        { tipo: 'gasto', fecha: '2026-10-31', monto: 999 },
        { tipo: 'gasto', fecha: '2026-11-01', monto: 100 },
      ],
    });

    const r: any = await service.getSummary(HOUSE);

    expect(r.month).toEqual({ income: 10000, spent: 100, remaining: 9900 });
  });

  it('S5: "this month" follows the app timezone (Havana), not UTC', async () => {
    // 2026-12-01T02:00Z is still Nov 30 21:00 in Havana.
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    const { service, transactionsService } = build({ income: 1000 });

    const r: any = await service.getSummary(HOUSE);

    expect(transactionsService.findByMonth).toHaveBeenCalledWith(HOUSE, 2026, 11);
    expect(r.householdExpenses.month).toBe('2026-11');
    expect(r.month).toEqual({ income: 1000, spent: 0, remaining: 1000 });
  });

  it('converts a foreign-currency gasto with the house rate (same write-time path as the rest of the codebase)', async () => {
    const txRepo: any = {
      create: jest.fn((data: any) => data),
      save: jest.fn(async (data: any) => ({ id: 'tx-1', createdAt: new Date(), ...data })),
      findOne: jest.fn(),
    };
    const houseCurrencies: any = {
      resolveRateToLocal: jest.fn().mockResolvedValue({ localCode: 'CUP', rate: 380 }),
    };
    const transactions = new TransactionsService(txRepo, houseCurrencies);
    const created = await transactions.create(
      {
        tipo: 'gasto',
        concepto: 'Cena',
        categoria: 'Salidas',
        fecha: '2026-11-10',
        metodoPago: 'efectivo',
        monto: 10,
        moneda: 'USD',
      },
      HOUSE,
    );
    expect(houseCurrencies.resolveRateToLocal).toHaveBeenCalledWith(HOUSE, 'USD', '2026-11-10');

    const { service } = build({ income: 10000, transactions: [created] });
    const r: any = await service.getSummary(HOUSE);

    // 10 USD × 380 CUP/USD = 3800 CUP
    expect(r.month).toEqual({ income: 10000, spent: 3800, remaining: 6200 });
  });

  it('S4: never counts the same money twice across the three real-spend sources', async () => {
    // The stores are independent (debt_payments, household-expenses, transactions): paying a debt
    // or saving a Compra/Salida does not create a gasto movement, so each amount counts exactly once.
    const { service } = build({
      income: 5000,
      transactions: [{ tipo: 'gasto', fecha: '2026-11-05', monto: 500 }],
      householdSpending: 700,
      debtPaid: 300,
    });

    const r: any = await service.getSummary(HOUSE);

    expect(r.month.spent).toBe(1500);
    expect(r.month.remaining).toBe(3500);
  });

  it('S13: includes confirmed installment reminders of the current Havana month in spent', async () => {
    const { service, installmentRemindersService } = build({
      income: 10000,
      transactions: [{ tipo: 'gasto', fecha: '2026-11-03', monto: 1200 }],
      householdSpending: 800,
      debtPaid: 450,
      reminders: 995.5,
    });

    const r: any = await service.getSummary(HOUSE);

    // Confirmed cuota/loan/card-minimum payments count as real spending of the month.
    // Debts are already in debtPaid (debt_payments); the reminders service excludes them.
    expect(installmentRemindersService.sumConfirmedForMonth).toHaveBeenCalledWith(HOUSE, '2026-11');
    expect(r.month).toEqual({ income: 10000, spent: 3445.5, remaining: 6554.5 });
  });

  it('S13: asks for confirmations of the app-timezone month, not the UTC month', async () => {
    // 2026-12-01T02:00Z is still Nov 30 21:00 in Havana.
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    const { service, installmentRemindersService } = build({ income: 1000, reminders: 250 });

    const r: any = await service.getSummary(HOUSE);

    expect(installmentRemindersService.sumConfirmedForMonth).toHaveBeenCalledWith(HOUSE, '2026-11');
    expect(r.month).toEqual({ income: 1000, spent: 250, remaining: 750 });
  });

  it('rounds spent and remaining to two decimals', async () => {
    const { service } = build({
      income: 1000,
      transactions: [
        { tipo: 'gasto', fecha: '2026-11-02', monto: 0.1 },
        { tipo: 'gasto', fecha: '2026-11-03', monto: 0.2 },
      ],
    });

    const r: any = await service.getSummary(HOUSE);

    expect(r.month).toEqual({ income: 1000, spent: 0.3, remaining: 999.7 });
  });

  it('S7: keeps every existing field and its planned meaning unchanged', async () => {
    const { service } = build({
      income: 10000,
      transactions: [{ tipo: 'gasto', fecha: '2026-11-03', monto: 1200 }],
      householdSpending: 900,
      householdSalidas: 500,
      debtPaid: 300,
    });

    const r: any = await service.getSummary(HOUSE);

    // Planned budget values stay as planned.
    expect(r.budget).toEqual({
      totalIncome: 10000,
      totalExpenses: 6000,
      available: 4000,
      savingsTarget: 0,
      advisory: 'ok',
    });
    // Existing householdExpenses block keeps summing salidas via sumLocalForMonth.
    expect(r.householdExpenses).toEqual({ month: '2026-11', total: 500 });
    expect(r.localCurrency).toBe('CUP');
    expect(r.exchangeRates).toEqual({ CUP: 1, USD: 380 });
    // New block is additive and uses real spend (1200 + 900 + 300).
    expect(r.month).toEqual({ income: 10000, spent: 2400, remaining: 7600 });
  });
});
