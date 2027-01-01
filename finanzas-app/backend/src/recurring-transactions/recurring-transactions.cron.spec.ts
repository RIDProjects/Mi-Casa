import 'reflect-metadata';
import { SCHEDULE_CRON_OPTIONS } from '@nestjs/schedule/dist/schedule.constants';
import { RecurringTransactionsCronService } from './recurring-transactions.cron';

describe('RecurringTransactionsCronService monthly job (S11)', () => {
  const originalTz = process.env.APP_TIMEZONE;

  afterEach(() => {
    jest.useRealTimers();
    if (originalTz === undefined) delete process.env.APP_TIMEZONE;
    else process.env.APP_TIMEZONE = originalTz;
  });

  function build(generateForMonth: jest.Mock, houses = [{ id: 'house-1' }, { id: 'house-2' }]) {
    const housesRepo = { find: jest.fn().mockResolvedValue(houses) };
    const cron = new RecurringTransactionsCronService({ generateForMonth } as any, housesRepo as any);
    return { cron, housesRepo };
  }

  it('runs for the current Havana month for every house and is idempotent on repeat', async () => {
    delete process.env.APP_TIMEZONE;
    // 2026-12-01T05:30Z = 2026-12-01 00:30 in America/Havana (CST, UTC-5).
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T05:30:00Z'));
    const done = new Set<string>();
    const generateForMonth = jest.fn(async (houseId: string, year: number, month: number) => {
      const key = `${houseId}|${year}-${month}`;
      if (done.has(key)) return { generated: 0 };
      done.add(key);
      return { generated: 1 };
    });
    const { cron } = build(generateForMonth);

    await expect(cron.handleMonthlyGeneration()).resolves.toEqual({ generated: 2 });
    await expect(cron.handleMonthlyGeneration()).resolves.toEqual({ generated: 0 });

    expect(generateForMonth).toHaveBeenCalledWith('house-1', 2026, 12);
    expect(generateForMonth).toHaveBeenCalledWith('house-2', 2026, 12);
    expect(done.size).toBe(2);
  });

  it('uses the Havana calendar month at the UTC boundary', async () => {
    delete process.env.APP_TIMEZONE;
    // 2026-12-01T02:00Z is still Nov 30 21:00 in America/Havana.
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    const generateForMonth = jest.fn().mockResolvedValue({ generated: 0 });
    const { cron } = build(generateForMonth, [{ id: 'house-1' }]);

    await cron.handleMonthlyGeneration();

    expect(generateForMonth).toHaveBeenCalledWith('house-1', 2026, 11);
  });

  it('keeps generating other houses when one house fails', async () => {
    delete process.env.APP_TIMEZONE;
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T05:30:00Z'));
    const generateForMonth = jest.fn(async (houseId: string) => {
      if (houseId === 'house-1') throw new Error('boom');
      return { generated: 1 };
    });
    const { cron } = build(generateForMonth);

    await expect(cron.handleMonthlyGeneration()).resolves.toEqual({ generated: 1 });
    expect(generateForMonth).toHaveBeenCalledWith('house-2', 2026, 12);
  });

  it('bootstrap catch-up skips mid-month items while the day-1 cron includes all active items', async () => {
    delete process.env.APP_TIMEZONE;
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T05:30:00Z'));
    const generateForMonth = jest.fn().mockResolvedValue({ generated: 0 });
    const { cron } = build(generateForMonth, [{ id: 'house-1' }]);

    await cron.onApplicationBootstrap();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(generateForMonth).toHaveBeenCalledWith('house-1', 2026, 12, { onlyCreatedBeforeMonth: true });

    generateForMonth.mockClear();
    await cron.handleMonthlyGeneration();
    expect(generateForMonth).toHaveBeenCalledWith('house-1', 2026, 12);
  });
});

describe('RecurringTransactionsCronService timezone config (S11)', () => {
  const originalTz = process.env.APP_TIMEZONE;

  afterEach(() => {
    if (originalTz === undefined) delete process.env.APP_TIMEZONE;
    else process.env.APP_TIMEZONE = originalTz;
    jest.resetModules();
  });

  function metadataOf(serviceClass: any) {
    return Reflect.getMetadata(SCHEDULE_CRON_OPTIONS, serviceClass.prototype.handleMonthlyGeneration);
  }

  it('schedules day 1 at 00:30 in America/Havana by default', () => {
    delete process.env.APP_TIMEZONE;
    expect(metadataOf(RecurringTransactionsCronService)).toMatchObject({
      cronTime: '30 0 1 * *',
      timeZone: 'America/Havana',
    });
  });

  it('takes the cron timeZone from APP_TIMEZONE', async () => {
    process.env.APP_TIMEZONE = 'Europe/Madrid';
    jest.resetModules();
    const reloaded = await import('./recurring-transactions.cron');

    expect(metadataOf(reloaded.RecurringTransactionsCronService)).toMatchObject({
      cronTime: '30 0 1 * *',
      timeZone: 'Europe/Madrid',
    });
  });

  it('falls back to America/Havana when APP_TIMEZONE is invalid', async () => {
    process.env.APP_TIMEZONE = 'Not/AZone';
    jest.resetModules();
    const reloaded = await import('./recurring-transactions.cron');

    expect(metadataOf(reloaded.RecurringTransactionsCronService)).toMatchObject({
      timeZone: 'America/Havana',
    });
  });
});
