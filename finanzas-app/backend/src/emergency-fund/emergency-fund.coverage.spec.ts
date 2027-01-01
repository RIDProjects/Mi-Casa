import { EmergencyFundService } from './emergency-fund.service';

/**
 * S6: getCoverage averages the last 3 COMPLETED months (excluding the partial
 * current month) using clamped month arithmetic in America/Havana and divides
 * by the months that actually have expense records.
 */
describe('EmergencyFundService.getCoverage — clamped months and covered divisor', () => {
  afterEach(() => jest.useRealTimers());

  function build(transactions: any[], balance = 900) {
    const fundRepo = {
      find: jest.fn().mockResolvedValue([
        { id: 'f1', currentBalance: balance, syncWithBudget: false, categories: [], targetMonths: 6, minimumMonths: 3, savingPeriodMonths: 12 },
      ]),
    } as any;
    const transactionsService = {
      findByRange: jest.fn().mockResolvedValue(transactions),
    } as any;
    const budgetService = { getEmergencyFundBasis: jest.fn() } as any;
    const service = new EmergencyFundService(fundRepo, {} as any, transactionsService, budgetService);
    return { service, transactionsService };
  }

  // 2026-11-15T15:00Z is Nov 15 10:00 in Havana.
  it('queries the last 3 completed months, excluding the partial current month', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-15T15:00:00Z'));
    const { service, transactionsService } = build([]);

    await service.getCoverage('house-1');

    expect(transactionsService.findByRange).toHaveBeenCalledWith('house-1', '2026-08-01', '2026-10-31');
  });

  it('clamps the month boundary at Mar 31 (Feb 28/29, not Mar 3)', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-31T15:00:00Z'));
    const { service, transactionsService } = build([]);

    await service.getCoverage('house-1');

    expect(transactionsService.findByRange).toHaveBeenCalledWith('house-1', '2025-12-01', '2026-02-28');
  });

  it('divides by the months that actually have expenses (2 of 3 -> divisor 2)', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-15T15:00:00Z'));
    const { service } = build(
      [
        { type: 'gasto', amount: 100, date: '2026-09-10' },
        { type: 'gasto', amount: 200, date: '2026-10-05' },
        { type: 'ingreso_fijo', amount: 5000, date: '2026-08-01' },
      ],
      900,
    );

    const result = await service.getCoverage('house-1');

    // 300 over 2 months with expenses = 150/month, balance 900 -> 6 months covered.
    expect(result.monthlyExpenses).toBe(150);
    expect(result.monthsCovered).toBe(6);
    expect(result.status).toBe('safe');
  });

  it('returns 0 months covered when there are no expenses', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-15T15:00:00Z'));
    const { service } = build([], 900);

    const result = await service.getCoverage('house-1');

    expect(result.monthlyExpenses).toBe(0);
    expect(result.monthsCovered).toBe(0);
  });
});
