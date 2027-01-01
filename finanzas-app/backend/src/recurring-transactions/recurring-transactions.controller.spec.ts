import { RecurringTransactionsController } from './recurring-transactions.controller';

describe('RecurringTransactionsController generate default month', () => {
  const originalTz = process.env.APP_TIMEZONE;
  afterEach(() => {
    jest.useRealTimers();
    if (originalTz === undefined) delete process.env.APP_TIMEZONE;
    else process.env.APP_TIMEZONE = originalTz;
  });

  it('uses the app timezone helper, not the server clock (APP_TIMEZONE=UTC)', () => {
    process.env.APP_TIMEZONE = 'UTC';
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    const { controller, service, req } = build();

    controller.generateForMonth(req);

    expect(service.generateForMonth).toHaveBeenCalledWith('house-1', 2026, 12);
  });

  function build() {
    const service = { generateForMonth: jest.fn().mockResolvedValue({ generated: 0 }) } as any;
    const controller = new RecurringTransactionsController(service);
    const req = { user: { house: { id: 'house-1' } } } as any;
    return { controller, service, req };
  }

  it('defaults year/month to the Havana month at 2026-12-01T02:00Z (November)', () => {
    // 2026-12-01T02:00Z is Nov 30 21:00 in America/Havana.
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    const { controller, service, req } = build();

    controller.generateForMonth(req);

    expect(service.generateForMonth).toHaveBeenCalledWith('house-1', 2026, 11);
  });

  it('uses explicit year/month when provided', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    const { controller, service, req } = build();

    controller.generateForMonth(req, '2027', '2');

    expect(service.generateForMonth).toHaveBeenCalledWith('house-1', 2027, 2);
  });
});
