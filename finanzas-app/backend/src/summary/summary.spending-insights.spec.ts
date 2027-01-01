import { SummaryService } from './summary.service';

/**
 * S6: getSpendingInsights builds its window with clamped month arithmetic in
 * the app timezone (America/Havana) and divides averages by the number of
 * months with records instead of a hardcoded 6.
 */
describe('SummaryService.getSpendingInsights — clamped window and covered-month divisor', () => {
  afterEach(() => jest.useRealTimers());

  function build(transactions: any[], emergencyFund: any = {}) {
    const transactionsService = {
      findByRange: jest.fn().mockResolvedValue(transactions),
    } as any;
    const emergencyFundService = {
      findAll: jest.fn().mockResolvedValue(emergencyFund.funds ?? []),
      getLatest: jest.fn().mockResolvedValue(emergencyFund.latest ?? null),
    } as any;
    const none = {} as any;
    const service = new SummaryService(
      none,
      none,
      none,
      none,
      none,
      none,
      emergencyFundService,
      none,
      transactionsService,
      none,
      none,
      none,
      none,
    );
    return { service, transactionsService, emergencyFundService };
  }

  // 2026-08-31T15:00Z is Aug 31 11:00 in Havana.
  it('queries 6 calendar months without setMonth overflow (Aug 31 -> Mar 1, not Mar 3)', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-31T15:00:00Z'));
    const { service, transactionsService } = build([]);

    await service.getSpendingInsights('house-1');

    expect(transactionsService.findByRange).toHaveBeenCalledWith('house-1', '2026-03-01', '2026-08-31');
  });

  it('uses the Havana day when UTC is already the next month (2026-12-01T02:00Z -> Nov 30)', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    const { service, transactionsService } = build([]);

    await service.getSpendingInsights('house-1');

    expect(transactionsService.findByRange).toHaveBeenCalledWith('house-1', '2026-06-01', '2026-11-30');
  });

  it('divides averages by the months actually covered (2 months of history, not 6)', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-15T15:00:00Z'));
    const { service } = build([
      { type: 'gasto', amount: 300, date: '2026-01-10', category: 'Taxi' },
      { type: 'gasto', amount: 500, date: '2026-02-10', category: 'Taxi' },
      { type: 'ingreso_fijo', amount: 2000, date: '2026-02-01' },
    ]);

    const result = await service.getSpendingInsights('house-1');

    expect(result.monthlyAverageExpenses).toBe(400);
    expect(result.monthlyAverageIncome).toBe(2000);
  });

  it('returns zero averages when there are no records', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-15T15:00:00Z'));
    const { service } = build([]);

    const result = await service.getSpendingInsights('house-1');

    expect(result.monthlyAverageExpenses).toBe(0);
    expect(result.monthlyAverageIncome).toBe(0);
  });

  it('uses the emergency fund current balance, not its target (optimalFund) for months covered (S10)', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-15T15:00:00Z'));
    const { service } = build(
      [{ type: 'gasto', amount: 1000, date: '2026-02-10', category: 'Taxi' }],
      {
        funds: [{ calculations: { optimalFund: 6000 } }],
        latest: { currentBalance: 2000 },
      },
    );

    const result = await service.getSpendingInsights('house-1');

    // 2000 current balance / 1000 average monthly expenses = 2 months (not 6000/1000 = 6).
    expect(result.monthsOfEmergencyFund).toBe(2);
  });

});
