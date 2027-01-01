import 'reflect-metadata';
import { RecurringTransactionsService } from './recurring-transactions.service';
import { RecurringTransaction } from '../database/entities/recurring-transaction.entity';
import { RecurringGeneration } from '../database/entities/recurring-generation.entity';
import { Transaction } from '../database/entities/transaction.entity';

interface FakeOptions {
  /** Forces the first two marker lookups to both see "not generated" before either proceeds. */
  barrier?: boolean;
}

function buildFakeBackend(recurring: RecurringTransaction[], options: FakeOptions = {}) {
  const generations = new Map<string, any>();
  const transactions: any[] = [];
  const recurringRows = recurring.map((r) => ({ ...r }));
  let seq = 0;

  const keyOf = (recurringId: string, month: string) => `${recurringId}|${month}`;

  let barrierReads = 0;
  let releaseBarrier: () => void;
  const barrier = new Promise<void>((resolve) => {
    releaseBarrier = resolve;
  });

  const generationRepo = {
    create: jest.fn((data) => ({ id: `gen-${++seq}`, ...data })),
    findOne: jest.fn(async ({ where }) => {
      const key = keyOf(where.recurringId, where.month);
      const seen = generations.get(key) ?? null;
      if (options.barrier && barrierReads < 2) {
        barrierReads++;
        if (barrierReads === 2) releaseBarrier();
        await barrier;
      }
      return seen;
    }),
    save: jest.fn(async (entity) => {
      const key = keyOf(entity.recurringId, entity.month);
      const existing = generations.get(key);
      if (existing && existing.id !== entity.id) {
        throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
      }
      const stored = { ...entity };
      generations.set(key, stored);
      return stored;
    }),
  };

  const transactionRepo = {
    create: jest.fn((data) => ({ id: `tx-${++seq}`, ...data })),
    save: jest.fn(async (entity) => {
      const stored = { ...entity };
      transactions.push(stored);
      return stored;
    }),
    find: jest.fn(async ({ where }) =>
      transactions.filter(
        (t) =>
          (t.house?.id ?? t.house_id) === where.house.id &&
          t.type === where.type &&
          t.concept === where.concept,
      ),
    ),
  };

  const recurringRepoForManager = {
    findOne: jest.fn(async ({ where }) => recurringRows.find((r) => r.id === where.id) ?? null),
    save: jest.fn(async (entity) => {
      const idx = recurringRows.findIndex((r) => r.id === entity.id);
      if (idx >= 0) recurringRows[idx] = { ...entity };
      return entity;
    }),
  };

  const manager = {
    getRepository: jest.fn((entity) => {
      if (entity === RecurringGeneration) return generationRepo;
      if (entity === Transaction) return transactionRepo;
      if (entity === RecurringTransaction) return recurringRepoForManager;
      throw new Error(`Unexpected entity repository: ${entity?.name}`);
    }),
  };

  const recurringRepo = {
    find: jest.fn(async ({ where }) =>
      recurringRows.filter((r) => r.house?.id === where.house.id && r.isActive === where.isActive),
    ),
    create: jest.fn((data) => data),
    save: jest.fn(async (data) => data),
  };

  const txRepo = {
    manager: {
      transaction: jest.fn(async (cb) => cb(manager)),
    },
    create: jest.fn((data) => data),
    save: jest.fn(async (data) => data),
  };

  const service = new RecurringTransactionsService(recurringRepo as any, txRepo as any);
  return { service, generations, transactions, recurringRows, manager };
}

function makeRecurring(overrides: Partial<RecurringTransaction> = {}): RecurringTransaction {
  return {
    id: 'rt-1',
    name: 'Renta',
    amount: 500,
    category: 'Casa',
    dayOfMonth: 15,
    isActive: true,
    lastGeneratedAt: null,
    createdAt: new Date('2025-01-01T12:00:00Z'),
    updatedAt: new Date('2025-01-01T12:00:00Z'),
    house: { id: 'house-1' } as any,
    ...overrides,
  } as RecurringTransaction;
}

describe('RecurringTransactionsService.generateForMonth idempotency (S11)', () => {
  it('generates once per month even when months are requested out of order (Dec, Nov, Dec)', async () => {
    const { service, generations, transactions } = buildFakeBackend([makeRecurring()]);

    await expect(service.generateForMonth('house-1', 2026, 12)).resolves.toEqual({ generated: 1 });
    await expect(service.generateForMonth('house-1', 2026, 11)).resolves.toEqual({ generated: 1 });
    await expect(service.generateForMonth('house-1', 2026, 12)).resolves.toEqual({ generated: 0 });

    expect(transactions.map((t) => t.date).sort()).toEqual(['2026-11-15', '2026-12-15']);
    expect(generations.size).toBe(2);
  });

  it('repeated calls for the same month never duplicate the transaction', async () => {
    const { service, transactions } = buildFakeBackend([makeRecurring()]);

    await service.generateForMonth('house-1', 2026, 10);
    await service.generateForMonth('house-1', 2026, 10);
    await service.generateForMonth('house-1', 2026, 10);

    expect(transactions).toHaveLength(1);
  });

  it('two concurrent calls for the same month create one transaction (unique violation is ignored)', async () => {
    const { service, generations, transactions } = buildFakeBackend([makeRecurring()], { barrier: true });

    const results = await Promise.all([
      service.generateForMonth('house-1', 2026, 12),
      service.generateForMonth('house-1', 2026, 12),
    ]);

    expect(results.reduce((sum, r) => sum + r.generated, 0)).toBe(1);
    expect(transactions).toHaveLength(1);
    expect(generations.size).toBe(1);
  });
});

describe('RecurringTransactionsService.generateForMonth pre-existing transactions (S11)', () => {
  function seedOldTransaction(overrides: Record<string, any> = {}) {
    return {
      id: 'old-tx-1',
      type: 'gasto',
      concept: 'Renta',
      category: 'Casa',
      amount: 500,
      paymentMethod: 'transferencia',
      currencyCode: null,
      originalAmount: null,
      exchangeRate: null,
      date: '2025-11-15',
      house: { id: 'house-1' },
      ...overrides,
    };
  }

  it('treats an existing matching transaction in an older month as already generated and links the marker', async () => {
    const { service, generations, transactions } = buildFakeBackend([makeRecurring()]);
    transactions.push(seedOldTransaction());

    await expect(service.generateForMonth('house-1', 2025, 11)).resolves.toEqual({ generated: 0 });

    expect(transactions).toHaveLength(1);
    expect(generations.get('rt-1|2025-11')).toMatchObject({
      recurringId: 'rt-1',
      month: '2025-11',
      transactionId: 'old-tx-1',
    });
  });

  it('does not treat a transaction with a different amount, category or foreign currency as already generated', async () => {
    const { service, transactions } = buildFakeBackend([makeRecurring()]);
    transactions.push(
      seedOldTransaction({ id: 'other-amount', amount: 499 }),
      seedOldTransaction({ id: 'other-category', category: 'Comida' }),
      seedOldTransaction({ id: 'foreign', currencyCode: 'USD', originalAmount: 20 }),
      seedOldTransaction({ id: 'other-month', date: '2025-10-15' }),
    );

    await expect(service.generateForMonth('house-1', 2025, 11)).resolves.toEqual({ generated: 1 });

    expect(transactions.filter((t) => t.date === '2025-11-15' && String(t.id).startsWith('tx-'))).toHaveLength(1);
  });
});

describe('RecurringTransactionsService.generateForMonth bootstrap catch-up (S11)', () => {
  it('skips items created mid-month for catch-up while cron/manual includes all active items', async () => {
    const oldItem = makeRecurring({
      id: 'rt-old',
      name: 'Renta',
      createdAt: new Date('2025-12-15T12:00:00Z'),
      updatedAt: new Date('2025-12-15T12:00:00Z'),
    });
    const midMonthItem = makeRecurring({
      id: 'rt-new',
      name: 'Internet',
      dayOfMonth: 5,
      createdAt: new Date('2026-01-10T12:00:00Z'),
      updatedAt: new Date('2026-01-10T12:00:00Z'),
    });

    const catchUp = buildFakeBackend([oldItem, midMonthItem]);
    await expect(
      catchUp.service.generateForMonth('house-1', 2026, 1, { onlyCreatedBeforeMonth: true }),
    ).resolves.toEqual({ generated: 1 });
    expect(catchUp.transactions.map((t) => t.concept)).toEqual(['Renta']);

    const cron = buildFakeBackend([oldItem, midMonthItem]);
    await expect(cron.service.generateForMonth('house-1', 2026, 1)).resolves.toEqual({ generated: 2 });
    expect(cron.transactions.map((t) => t.concept).sort()).toEqual(['Internet', 'Renta']);
  });

  it('treats an item updated/reactivated mid-month as mid-month (skips bootstrap catch-up)', async () => {
    const reactivated = makeRecurring({
      createdAt: new Date('2025-12-15T12:00:00Z'),
      updatedAt: new Date('2026-01-20T12:00:00Z'),
    });
    const { service, transactions } = buildFakeBackend([reactivated]);

    await expect(
      service.generateForMonth('house-1', 2026, 1, { onlyCreatedBeforeMonth: true }),
    ).resolves.toEqual({ generated: 0 });
    expect(transactions).toHaveLength(0);
  });
});

describe('RecurringTransactionsService.generateForMonth day clamp (S11)', () => {
  it('maps day 29-31 to the last day of shorter months', async () => {
    const { service, transactions } = buildFakeBackend([
      makeRecurring({ dayOfMonth: 31 }),
      makeRecurring({ id: 'rt-29', name: 'Extra', dayOfMonth: 29 }),
    ]);

    await service.generateForMonth('house-1', 2026, 2);
    await service.generateForMonth('house-1', 2024, 2);
    await service.generateForMonth('house-1', 2026, 4);

    const rentDates = transactions.filter((t) => t.concept === 'Renta').map((t) => t.date).sort();
    const extraDates = transactions.filter((t) => t.concept === 'Extra').map((t) => t.date).sort();

    expect(rentDates).toEqual(['2024-02-29', '2026-02-28', '2026-04-30']);
    expect(extraDates).toEqual(['2024-02-29', '2026-02-28', '2026-04-29']);
  });
});
