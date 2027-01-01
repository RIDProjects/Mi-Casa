import { todayInAppTimezone } from '../common/dates';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { HouseCurrenciesService } from './house-currencies.service';
import { HouseCurrency } from '../database/entities/house-currency.entity';
import { ExchangeRate } from '../database/entities/exchange-rate.entity';
import { House } from '../database/entities/house.entity';

/**
 * Unit tests for `resolveRateToLocal`, the strict rate lookup used by the
 * household-expenses write path (create/update). Unlike `getRates()`
 * (display-only, silently falls back to rate 1), this method must hard-fail
 * when no exchange rate is configured for the entered→local currency pair.
 *
 * These cases also document the S8 rate-resolution rule shared with
 * `resolveSnapshotRate`: newest rate on/before the record date (direct or
 * inverse), earliest later rate only as a last resort, 400 when no rate
 * exists at all (never the newest overall rate, never a fabricated 1).
 */
describe('HouseCurrenciesService.resolveRateToLocal', () => {
  let service: HouseCurrenciesService;
  let repo: jest.Mocked<Repository<HouseCurrency>>;
  let ratesRepo: jest.Mocked<Repository<ExchangeRate>>;

  const HOUSE_ID = 'house-1';
  const LOCAL = { id: 'cur-cup', currencyCode: 'CUP', isLocal: true, isActive: true };
  const USD_CURRENCY = { id: 'cur-usd', currencyCode: 'USD', isLocal: false, isActive: true };

  let queryBuilder: {
    where: jest.Mock;
    andWhere: jest.Mock;
    orderBy: jest.Mock;
    getOne: jest.Mock;
  };

  beforeEach(() => {
    queryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };

    repo = {
      findOne: jest.fn(),
    } as unknown as jest.Mocked<Repository<HouseCurrency>>;

    ratesRepo = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    } as unknown as jest.Mocked<Repository<ExchangeRate>>;

    service = new HouseCurrenciesService(repo, ratesRepo, {} as any);
    (service as any).getLocalCurrency = jest.fn().mockResolvedValue(LOCAL);
  });

  it('returns rate 1 when the entered currency is already the local currency', async () => {
    const result = await service.resolveRateToLocal(HOUSE_ID, 'CUP', '2026-01-15');

    expect(result).toEqual({ localCode: 'CUP', rate: 1 });
    expect(repo.findOne).not.toHaveBeenCalled();
  });

  it('uses the newest rate with date <= the expense date when one exists', async () => {
    repo.findOne.mockResolvedValue(USD_CURRENCY as any);
    queryBuilder.getOne.mockResolvedValue({ rate: 380 });

    const result = await service.resolveRateToLocal(HOUSE_ID, 'USD', '2026-01-15');

    expect(result).toEqual({ localCode: 'CUP', rate: 380 });
    expect(queryBuilder.andWhere).toHaveBeenCalledWith('er.date <= :onDate', {
      onDate: '2026-01-15',
    });
    expect(ratesRepo.findOne).not.toHaveBeenCalled();
  });

  it('falls back to the earliest later rate (never the newest overall) when none exists on/before the date', async () => {
    repo.findOne.mockResolvedValue(USD_CURRENCY as any);
    queryBuilder.getOne
      .mockResolvedValueOnce(null) // direct on/before
      .mockResolvedValueOnce(null) // inverse on/before
      .mockResolvedValueOnce({ rate: 410 }); // earliest direct after
    ratesRepo.findOne.mockResolvedValue({ rate: 999 } as any);

    const result = await service.resolveRateToLocal(HOUSE_ID, 'USD', '2026-01-15');

    expect(result).toEqual({ localCode: 'CUP', rate: 410 });
    expect(queryBuilder.andWhere).toHaveBeenCalledWith('er.date > :onDate', {
      onDate: '2026-01-15',
    });
    expect(queryBuilder.orderBy).toHaveBeenCalledWith('er.date', 'ASC');
    expect(ratesRepo.findOne).not.toHaveBeenCalled();
  });

  it('scopes the dated rate query by house', async () => {
    repo.findOne.mockResolvedValue(USD_CURRENCY as any);
    queryBuilder.getOne.mockResolvedValue({ rate: 380 });

    await service.resolveRateToLocal(HOUSE_ID, 'USD', '2026-01-15');

    expect(queryBuilder.where).toHaveBeenCalledWith('er.house_id = :houseId', {
      houseId: HOUSE_ID,
    });
  });

  it('throws 400 when no exchange rate exists at all for the pair', async () => {
    repo.findOne.mockResolvedValue(USD_CURRENCY as any);
    queryBuilder.getOne.mockResolvedValue(null);
    ratesRepo.findOne.mockResolvedValue(null);

    await expect(
      service.resolveRateToLocal(HOUSE_ID, 'USD', '2026-01-15'),
    ).rejects.toThrow('No hay tasa de cambio configurada para USD → CUP');
  });

  it('throws 400 when the currency is not active in the house', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(
      service.resolveRateToLocal(HOUSE_ID, 'EUR', '2026-01-15'),
    ).rejects.toThrow(BadRequestException);
    expect(queryBuilder.getOne).not.toHaveBeenCalled();
  });

  it('throws 400 when the house has no local currency configured', async () => {
    (service as any).getLocalCurrency = jest.fn().mockResolvedValue(null);

    await expect(
      service.resolveRateToLocal(HOUSE_ID, 'USD', '2026-01-15'),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('HouseCurrenciesService rate scoping by house', () => {
  let service: HouseCurrenciesService;
  let repo: jest.Mocked<Repository<HouseCurrency>>;
  let ratesRepo: jest.Mocked<Repository<ExchangeRate>>;

  const HOUSE_ID = 'house-1';

  beforeEach(() => {
    repo = { find: jest.fn() } as unknown as jest.Mocked<Repository<HouseCurrency>>;
    ratesRepo = {
      findOne: jest.fn(),
      create: jest.fn((x) => x),
      save: jest.fn((x) => Promise.resolve(x)),
    } as unknown as jest.Mocked<Repository<ExchangeRate>>;
    service = new HouseCurrenciesService(repo, ratesRepo, {} as any);
  });

  it('getRates only reads rates belonging to the house', async () => {
    repo.find.mockResolvedValue([
      { currencyCode: 'CUP', isLocal: true },
      { currencyCode: 'USD', isLocal: false },
    ] as any);
    ratesRepo.findOne.mockResolvedValue({ rate: 380 } as any);

    const rates = await service.getRates(HOUSE_ID);

    expect(rates).toEqual({ CUP: 1, USD: 380 });
    expect(ratesRepo.findOne).toHaveBeenCalledWith({
      where: { house: { id: HOUSE_ID }, fromCurrency: 'USD', toCurrency: 'CUP' },
      order: { date: 'DESC' },
    });
  });

  it('upsertRate looks up today\'s row within the house only', async () => {
    ratesRepo.findOne.mockResolvedValue(null);

    await service.upsertRate(HOUSE_ID, { fromCurrency: 'USD', toCurrency: 'CUP', rate: 400 });

    expect(ratesRepo.findOne).toHaveBeenCalledWith({
      where: expect.objectContaining({
        house: { id: HOUSE_ID },
        fromCurrency: 'USD',
        toCurrency: 'CUP',
      }),
    });
  });

  it('upsertRate saves new rows attached to the house', async () => {
    ratesRepo.findOne.mockResolvedValue(null);

    await service.upsertRate(HOUSE_ID, { fromCurrency: 'USD', toCurrency: 'CUP', rate: 400 });

    expect(ratesRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ house: { id: HOUSE_ID }, rate: 400 }),
    );
  });
});

describe('HouseCurrenciesService inverse-rate fallback', () => {
  let service: HouseCurrenciesService;
  let repo: jest.Mocked<Repository<HouseCurrency>>;
  let ratesRepo: jest.Mocked<Repository<ExchangeRate>>;
  let queryBuilder: { where: jest.Mock; andWhere: jest.Mock; orderBy: jest.Mock; getOne: jest.Mock };

  const HOUSE_ID = 'house-1';

  beforeEach(() => {
    queryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };
    repo = { find: jest.fn(), findOne: jest.fn() } as unknown as jest.Mocked<Repository<HouseCurrency>>;
    ratesRepo = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    } as unknown as jest.Mocked<Repository<ExchangeRate>>;
    service = new HouseCurrenciesService(repo, ratesRepo, {} as any);
  });

  it('resolveRateToLocal inverts the opposite-direction rate on/before the date when only local → X exists', async () => {
    (service as any).getLocalCurrency = jest
      .fn()
      .mockResolvedValue({ currencyCode: 'CUP', isLocal: true });
    repo.findOne.mockResolvedValue({ currencyCode: 'USD', isActive: true } as any);
    // USD → CUP: nothing; CUP → USD on/before the date: 0.0025
    queryBuilder.getOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ rate: 0.0025 });

    const result = await service.resolveRateToLocal(HOUSE_ID, 'USD', '2026-01-15');

    expect(result.localCode).toBe('CUP');
    expect(result.rate).toBeCloseTo(400, 6);
  });

  it('resolveRateToLocal inverts the earliest later rate as a last resort', async () => {
    (service as any).getLocalCurrency = jest
      .fn()
      .mockResolvedValue({ currencyCode: 'CUP', isLocal: true });
    repo.findOne.mockResolvedValue({ currencyCode: 'USD', isActive: true } as any);
    queryBuilder.getOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ rate: 0.0125 });

    const result = await service.resolveRateToLocal(HOUSE_ID, 'USD', '2026-01-15');

    expect(result.localCode).toBe('CUP');
    expect(result.rate).toBeCloseTo(80, 6);
  });

  it('getRates returns null (not 1) for a currency without any rate', async () => {
    repo.find.mockResolvedValue([
      { currencyCode: 'CUP', isLocal: true },
      { currencyCode: 'USD', isLocal: false },
    ] as any);
    ratesRepo.findOne.mockResolvedValue(null);

    const rates = await service.getRates(HOUSE_ID);

    expect(rates).toEqual({ CUP: 1, USD: null });
  });

  it('getRates inverts the opposite-direction rate when only local → X exists', async () => {
    repo.find.mockResolvedValue([
      { currencyCode: 'CUP', isLocal: true },
      { currencyCode: 'USD', isLocal: false },
    ] as any);
    ratesRepo.findOne.mockImplementation((async (opts: any) =>
      opts.where.fromCurrency === 'CUP' ? { rate: 0.004 } : null) as any);

    const rates = await service.getRates(HOUSE_ID);

    expect(rates.CUP).toBe(1);
    expect(rates.USD).toBeCloseTo(250, 6);
  });
});

/**
 * S7: snapshot rate lookup for historical records. Rate on/before the record
 * date first; the earliest later rate is only a flagged last resort.
 */
describe('HouseCurrenciesService.resolveSnapshotRate', () => {
  let service: HouseCurrenciesService;
  let repo: jest.Mocked<Repository<HouseCurrency>>;
  let ratesRepo: jest.Mocked<Repository<ExchangeRate>>;
  let queryBuilder: { where: jest.Mock; andWhere: jest.Mock; orderBy: jest.Mock; getOne: jest.Mock };

  const HOUSE_ID = 'house-1';

  beforeEach(() => {
    queryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };
    repo = { findOne: jest.fn() } as unknown as jest.Mocked<Repository<HouseCurrency>>;
    ratesRepo = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    } as unknown as jest.Mocked<Repository<ExchangeRate>>;
    service = new HouseCurrenciesService(repo, ratesRepo, {} as any);
    (service as any).getLocalCurrency = jest
      .fn()
      .mockResolvedValue({ currencyCode: 'CUP', isLocal: true });
  });

  it('returns rate 1 for the local currency without querying rates', async () => {
    const result = await (service as any).resolveSnapshotRate(HOUSE_ID, 'CUP', '2026-01-15');

    expect(result).toEqual({ localCode: 'CUP', rate: 1, usedLaterRate: false });
    expect(ratesRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('uses the newest rate on/before the record date', async () => {
    queryBuilder.getOne.mockResolvedValueOnce({ rate: 380 });

    const result = await (service as any).resolveSnapshotRate(HOUSE_ID, 'USD', '2026-01-15');

    expect(result).toEqual({ localCode: 'CUP', rate: 380, usedLaterRate: false });
    expect(queryBuilder.andWhere).toHaveBeenCalledWith('er.date <= :onDate', {
      onDate: '2026-01-15',
    });
  });

  it('inverts the opposite-direction rate on/before the record date', async () => {
    queryBuilder.getOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ rate: 0.0025 });

    const result = await (service as any).resolveSnapshotRate(HOUSE_ID, 'USD', '2026-01-15');

    expect(result.localCode).toBe('CUP');
    expect(result.rate).toBeCloseTo(400, 6);
    expect(result.usedLaterRate).toBe(false);
  });

  it('falls back to the EARLIEST later rate only when none exists on/before the date', async () => {
    queryBuilder.getOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ rate: 410 });

    const result = await (service as any).resolveSnapshotRate(HOUSE_ID, 'USD', '2026-01-15');

    expect(result).toEqual({ localCode: 'CUP', rate: 410, usedLaterRate: true });
    expect(queryBuilder.andWhere).toHaveBeenCalledWith('er.date > :onDate', {
      onDate: '2026-01-15',
    });
    expect(queryBuilder.orderBy).toHaveBeenCalledWith('er.date', 'ASC');
  });

  it('returns null instead of fabricating a rate when none exists', async () => {
    queryBuilder.getOne.mockResolvedValue(null);

    const result = await (service as any).resolveSnapshotRate(HOUSE_ID, 'USD', '2026-01-15');

    expect(result).toBeNull();
  });

  it('returns null when the house has no local currency', async () => {
    (service as any).getLocalCurrency = jest.fn().mockResolvedValue(null);

    const result = await (service as any).resolveSnapshotRate(HOUSE_ID, 'USD', '2026-01-15');

    expect(result).toBeNull();
  });
});

/**
 * S9: changing the house local currency converts every persisted
 * local-currency amount from the old local (L0) to the new local (L1) with the
 * rate L0→L1 of each record's own date, inside the same DB transaction.
 * A missing rate aborts the whole change with a Spanish 400 and writes nothing.
 */
describe('HouseCurrenciesService.setLocal (S9: convert everything with the rate of each date)', () => {
  const HOUSE_ID = 'house-1';

  const shiftDate = (iso: string, days: number): string => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  };
  const TODAY = todayInAppTimezone();
  const BEFORE_ALL = shiftDate(TODAY, -90); // before any seeded rate
  const EARLY = shiftDate(TODAY, -60); // first rate: 1 CUP = 0.002 USD
  const BETWEEN = shiftDate(TODAY, -45); // between EARLY and MID
  const MID = shiftDate(TODAY, -30); // second rate: 1 CUP = 0.0025 USD
  const AFTER_MID = shiftDate(TODAY, -15); // after MID, before today
  const FUTURE = shiftDate(TODAY, 30);

  const RATE_EARLY = 0.002;
  const RATE_MID = 0.0025;

  let service: HouseCurrenciesService;
  let repo: jest.Mocked<Repository<HouseCurrency>>;
  let dataSource: { transaction: jest.Mock };
  let manager: {
    findOne: jest.Mock;
    find: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    update: jest.Mock;
    query: jest.Mock;
  };
  let currencies: Array<{ id: string; currencyCode: string; isActive: boolean }>;
  let localCurrencyId: string;
  let rates: Array<{ fromCurrency: string; toCurrency: string; rate: number; date: string }>;
  let savedRates: Array<{ fromCurrency: string; toCurrency: string; rate: number; date: string }>;
  let tables: Record<string, any[]>;
  let rowUpdates: Array<{ table: string; id: string; values: Record<string, any> }>;
  let currencyUpdates: Array<{ criteria: any; values: any }>;

  /** CUP→USD: 0.002 from EARLY, 0.0025 from MID (so today's factor is 0.0025). */
  const seedRates = () => {
    rates.push({ fromCurrency: 'CUP', toCurrency: 'USD', rate: RATE_EARLY, date: EARLY });
    rates.push({ fromCurrency: 'CUP', toCurrency: 'USD', rate: RATE_MID, date: MID });
  };

  const updateFor = (table: string, id: string) =>
    rowUpdates.find((u) => u.table === table && u.id === id);

  beforeEach(() => {
    rates = [];
    savedRates = [];
    tables = {};
    rowUpdates = [];
    currencyUpdates = [];
    currencies = [
      { id: 'c', currencyCode: 'CUP', isActive: true },
      { id: 'u', currencyCode: 'USD', isActive: true },
      { id: 'e', currencyCode: 'EUR', isActive: true },
    ];
    localCurrencyId = 'c'; // old local = CUP

    manager = {
      findOne: jest.fn(async (entity: any, opts: any) => {
        const w = opts?.where ?? {};
        if (entity === House) return { id: w.id };
        if (entity === HouseCurrency) {
          if (w.isLocal) return currencies.find((c) => c.id === localCurrencyId) ?? null;
          if (w.id) return currencies.find((c) => c.id === w.id) ?? null;
          return null;
        }
        if (entity === ExchangeRate) {
          return (
            rates.find(
              (r) =>
                r.fromCurrency === w.fromCurrency &&
                r.toCurrency === w.toCurrency &&
                (w.date ? r.date === w.date : true),
            ) ?? null
          );
        }
        return null;
      }),
      find: jest.fn(async (entity: any) => {
        if (entity === ExchangeRate) return rates.map((r) => ({ ...r }));
        if (entity === HouseCurrency) return currencies.filter((c) => c.isActive);
        return [];
      }),
      create: jest.fn((_entity: any, row: any) => row),
      save: jest.fn(async (entity: any, row: any) => {
        if (entity === ExchangeRate) {
          savedRates.push(row);
          rates.push(row);
        }
        return row;
      }),
      update: jest.fn(async (entity: any, criteria: any, values: any) => {
        if (entity === HouseCurrency) {
          currencyUpdates.push({ criteria, values });
          if (values.isLocal === true && criteria?.id) localCurrencyId = criteria.id;
        }
      }),
      query: jest.fn(async (sql: string, params: any[] = []) => {
        const select = /^\s*SELECT\b[\s\S]*?\bFROM\s+"([a-z_]+)"/i.exec(sql);
        if (select) return tables[select[1]] ?? [];
        const update =
          /^\s*UPDATE\s+"([a-z_]+)"\s+SET\s+([\s\S]+?)\s+WHERE\s+"id"\s*=\s*\$1\s*$/i.exec(sql);
        if (update) {
          const values: Record<string, any> = {};
          for (const [, column, index] of update[2].matchAll(/"([A-Za-z_]+)"\s*=\s*\$(\d+)/g)) {
            values[column] = params[Number(index) - 1];
          }
          rowUpdates.push({ table: update[1], id: params[0], values });
          return [];
        }
        return [];
      }),
    };
    dataSource = {
      transaction: jest.fn(async (cb: any) => {
        const savedLen = savedRates.length;
        const ratesLen = rates.length;
        const rowLen = rowUpdates.length;
        const curLen = currencyUpdates.length;
        const prevLocal = localCurrencyId;
        try {
          return await cb(manager);
        } catch (error) {
          // Simulate the DB rolling the whole transaction back on any error.
          savedRates.length = savedLen;
          rates.length = ratesLen;
          rowUpdates.length = rowLen;
          currencyUpdates.length = curLen;
          localCurrencyId = prevLocal;
          throw error;
        }
      }),
    };
    repo = { findOne: jest.fn() } as unknown as jest.Mocked<Repository<HouseCurrency>>;
    service = new HouseCurrenciesService(repo, {} as any, dataSource as any);
    (service as any).logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  });

  describe('converts every table with the rate of its own date', () => {
    it('transactions: local amount with the record date rate; local rows keep their original snapshot; foreign amounts keep original and currency; exchangeRate recomputed to the new local', async () => {
      seedRates();
      tables.transactions = [
        { id: 't-local', rec_date: BETWEEN, amount: '1000.00', originalAmount: null, currencyCode: null, exchangeRate: null },
        { id: 't-eur', rec_date: BETWEEN, amount: '5500.00', originalAmount: '10.00', currencyCode: 'EUR', exchangeRate: '550.000000000000' },
        { id: 't-usd', rec_date: AFTER_MID, amount: '5000.00', originalAmount: '10.00', currencyCode: 'USD', exchangeRate: '500.000000000000' },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      const local = updateFor('transactions', 't-local')!.values;
      expect(local).toEqual({
        amount: 2, // 1000 * 0.002
        originalAmount: 1000,
        currencyCode: 'CUP',
        exchangeRate: 0.002,
      });
      const eur = updateFor('transactions', 't-eur')!.values;
      expect(eur.amount).toBeCloseTo(11, 6); // 5500 * 0.002
      expect(eur.exchangeRate).toBeCloseTo(1.1, 9); // 550 * 0.002 USD per EUR
      expect(eur.originalAmount).toBeUndefined();
      expect(eur.currencyCode).toBeUndefined();
      const usd = updateFor('transactions', 't-usd')!.values;
      expect(usd).toEqual({ amount: 10, originalAmount: null, currencyCode: null, exchangeRate: null });
    });

    it('transactions: tiny local amount survives CUP→USD→CUP exactly (round trip via originalAmount)', async () => {
      seedRates();
      tables.transactions = [
        { id: 't-tiny', rec_date: BETWEEN, amount: '0.01', originalAmount: null, currencyCode: null, exchangeRate: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('transactions', 't-tiny')!.values).toEqual({
        amount: 0,
        originalAmount: 0.01,
        currencyCode: 'CUP',
        exchangeRate: 0.002,
      });

      // Simulate the stored row after the first switch and switch back USD→CUP.
      rowUpdates.length = 0;
      localCurrencyId = 'u';
      tables.transactions = [
        { id: 't-tiny', rec_date: BETWEEN, amount: '0.00', originalAmount: '0.01', currencyCode: 'CUP', exchangeRate: '0.002000000000' },
      ];

      await service.setLocal(HOUSE_ID, 'c');

      expect(updateFor('transactions', 't-tiny')!.values).toEqual({
        amount: 0.01,
        originalAmount: null,
        currencyCode: null,
        exchangeRate: null,
      });
    });

    it('transactions: local 333.33 restores exactly after CUP→USD→CUP even with a rounded local amount in between', async () => {
      seedRates();
      tables.transactions = [
        { id: 't-333', rec_date: BETWEEN, amount: '333.33', originalAmount: null, currencyCode: null, exchangeRate: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('transactions', 't-333')!.values).toEqual({
        amount: 0.67, // 333.33 * 0.002
        originalAmount: 333.33,
        currencyCode: 'CUP',
        exchangeRate: 0.002,
      });

      rowUpdates.length = 0;
      localCurrencyId = 'u';
      tables.transactions = [
        { id: 't-333', rec_date: BETWEEN, amount: '0.67', originalAmount: '333.33', currencyCode: 'CUP', exchangeRate: '0.002000000000' },
      ];

      await service.setLocal(HOUSE_ID, 'c');

      expect(updateFor('transactions', 't-333')!.values).toEqual({
        amount: 333.33,
        originalAmount: null,
        currencyCode: null,
        exchangeRate: null,
      });
    });

    it('household_expenses: amountLocal and exchangeRate converted with the record date; amount in its own currency unchanged', async () => {
      seedRates();
      tables.household_expenses = [
        { id: 'h-cup', rec_date: BETWEEN, amount: '1000.00', currencyCode: 'CUP', amountLocal: '1000.00', exchangeRate: '1.000000000000' },
        { id: 'h-usd', rec_date: BETWEEN, amount: '10.00', currencyCode: 'USD', amountLocal: '5000.00', exchangeRate: '500.000000000000' },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      const cup = updateFor('household_expenses', 'h-cup')!.values;
      expect(cup.amountLocal).toBeCloseTo(2, 6);
      expect(cup.exchangeRate).toBeCloseTo(0.002, 12);
      expect(cup.amount).toBeUndefined();
      const usd = updateFor('household_expenses', 'h-usd')!.values;
      expect(usd.amountLocal).toBe(10);
      expect(usd.exchangeRate).toBe(1);
      expect(usd.amount).toBeUndefined();
    });

    it('purchase_items: amountLocal/exchangeRate snapshots converted with the item date (createdAt); implicit-local items relabelled', async () => {
      seedRates();
      tables.purchase_items = [
        { id: 'p-cup', rec_date: BETWEEN, quantity: '2.00', unitPrice: '500.00', currency: 'CUP', amountLocal: '1000.00', exchangeRate: '1.000000000000' },
        { id: 'p-null', rec_date: BETWEEN, quantity: '1.00', unitPrice: '300.00', currency: null, amountLocal: '300.00', exchangeRate: '1.000000000000' },
        { id: 'p-usd', rec_date: AFTER_MID, quantity: '1.00', unitPrice: '10.00', currency: 'USD', amountLocal: '4000.00', exchangeRate: '400.000000000000' },
        { id: 'p-legacy', rec_date: BETWEEN, quantity: '1.00', unitPrice: '10.00', currency: 'EUR', amountLocal: null, exchangeRate: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      const cup = updateFor('purchase_items', 'p-cup')!.values;
      expect(cup.amountLocal).toBeCloseTo(2, 6);
      expect(cup.exchangeRate).toBeCloseTo(0.002, 12);
      expect(cup.currency).toBeUndefined();
      const nul = updateFor('purchase_items', 'p-null')!.values;
      expect(nul.amountLocal).toBeCloseTo(0.6, 6);
      expect(nul.exchangeRate).toBeCloseTo(0.002, 12);
      expect(nul.currency).toBe('CUP'); // implicit local is now honestly labelled with the old currency
      const usd = updateFor('purchase_items', 'p-usd')!.values;
      expect(usd.amountLocal).toBe(10);
      expect(usd.exchangeRate).toBe(1);
      expect(usd.currency).toBeUndefined();
      expect(updateFor('purchase_items', 'p-legacy')).toBeUndefined(); // NULL snapshot stays NULL
    });

    it("debts (today): amount, minimumPayment and monthlyPayment converted with today's rate", async () => {
      seedRates();
      tables.debts = [
        { id: 'd1', amount: '1000.00', minimumPayment: '100.00', monthlyPayment: '200.00' },
        { id: 'd2', amount: '1000.00', minimumPayment: null, monthlyPayment: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      const d1 = updateFor('debts', 'd1')!.values;
      expect(d1.amount).toBeCloseTo(2.5, 6); // 1000 * 0.0025
      expect(d1.minimumPayment).toBeCloseTo(0.25, 6);
      expect(d1.monthlyPayment).toBeCloseTo(0.5, 6);
      const d2 = updateFor('debts', 'd2')!.values;
      expect(d2.amount).toBeCloseTo(2.5, 6);
      expect(d2.minimumPayment).toBeUndefined();
      expect(d2.monthlyPayment).toBeUndefined();
    });

    it('debt_payments: amounts converted with the payment date (createdAt)', async () => {
      seedRates();
      tables.debt_payments = [{ id: 'dp1', rec_date: BETWEEN, amount: '1000.00' }];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('debt_payments', 'dp1')!.values.amount).toBeCloseTo(2, 6);
    });

    it('credit_cards (today): currentBalance, creditLimit and minimumPayment', async () => {
      seedRates();
      tables.credit_cards = [
        { id: 'cc1', currentBalance: '1000.00', creditLimit: '20000.00', minimumPayment: '100.00' },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      const v = updateFor('credit_cards', 'cc1')!.values;
      expect(v.currentBalance).toBeCloseTo(2.5, 6);
      expect(v.creditLimit).toBeCloseTo(50, 6);
      expect(v.minimumPayment).toBeCloseTo(0.25, 6);
    });

    it('loans (today): initialDebt, currentDebt and monthlyPayment', async () => {
      seedRates();
      tables.loans = [
        { id: 'l1', initialDebt: '10000.00', currentDebt: '4000.00', monthlyPayment: '400.00' },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      const v = updateFor('loans', 'l1')!.values;
      expect(v.initialDebt).toBeCloseTo(25, 6);
      expect(v.currentDebt).toBeCloseTo(10, 6);
      expect(v.monthlyPayment).toBeCloseTo(1, 6);
    });

    it('cuotas: totalAmount and installmentAmount converted with the startDate', async () => {
      seedRates();
      tables.cuotas = [
        { id: 'q1', rec_date: BETWEEN, totalAmount: '1000.00', installmentAmount: '100.00' },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      const v = updateFor('cuotas', 'q1')!.values;
      expect(v.totalAmount).toBeCloseTo(2, 6);
      expect(v.installmentAmount).toBeCloseTo(0.2, 6);
    });

    it('savings_goals (today): goalAmount and currentSavings', async () => {
      seedRates();
      tables.savings_goals = [{ id: 'g1', goalAmount: '4000.00', currentSavings: '1000.00' }];

      await service.setLocal(HOUSE_ID, 'u');

      const v = updateFor('savings_goals', 'g1')!.values;
      expect(v.goalAmount).toBeCloseTo(10, 6);
      expect(v.currentSavings).toBeCloseTo(2.5, 6);
    });

    it('emergency fund (today): currentBalance and its category targets', async () => {
      seedRates();
      tables.emergency_funds = [{ id: 'f1', currentBalance: '1000.00' }];
      tables.expense_categories = [{ id: 'ec1', monthlyAmount: '400.00' }];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('emergency_funds', 'f1')!.values.currentBalance).toBeCloseTo(2.5, 6);
      expect(updateFor('expense_categories', 'ec1')!.values.monthlyAmount).toBeCloseTo(1, 6);
    });

    it('assets (today): value', async () => {
      seedRates();
      tables.assets = [{ id: 'a1', value: '1000.00' }];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('assets', 'a1')!.values.value).toBeCloseTo(2.5, 6);
    });

    it('investments keep their explicit currency on every local-currency switch (a USD investment stays USD 50)', async () => {
      seedRates();
      tables.investments = [
        { id: 'i-cup', amount: '1000.00', currency: 'CUP' },
        { id: 'i-eur', amount: '100.00', currency: 'EUR' },
        { id: 'i-usd', amount: '50.00', currency: 'USD' },
      ];

      await service.setLocal(HOUSE_ID, 'u'); // CUP → USD

      expect(updateFor('investments', 'i-cup')).toBeUndefined();
      expect(updateFor('investments', 'i-eur')).toBeUndefined();
      expect(updateFor('investments', 'i-usd')).toBeUndefined();

      // Switch back USD → CUP: the USD investment must still be USD 50.
      rowUpdates.length = 0;
      localCurrencyId = 'u';
      await service.setLocal(HOUSE_ID, 'c');

      expect(updateFor('investments', 'i-usd')).toBeUndefined();
      expect(updateFor('investments', 'i-cup')).toBeUndefined();
      expect(updateFor('investments', 'i-eur')).toBeUndefined();
    });

    it('net_worth_snapshots: converted with the snapshot date', async () => {
      seedRates();
      tables.net_worth_snapshots = [
        { id: 'n1', rec_date: BETWEEN, totalAssets: '1000.00', totalLiabilities: '500.00', netWorth: '500.00' },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      const v = updateFor('net_worth_snapshots', 'n1')!.values;
      expect(v.totalAssets).toBeCloseTo(2, 6);
      expect(v.totalLiabilities).toBeCloseTo(1, 6);
      expect(v.netWorth).toBeCloseTo(1, 6);
    });

    it('installment_confirmations: pending uses today (same as obligation balance); confirmed/dismissed keep the reminder date', async () => {
      seedRates();
      tables.installment_confirmations = [
        { id: 'ic1', rec_date: BETWEEN, amount_local: '1000.00', status: 'pending' },
        { id: 'ic2', rec_date: BETWEEN, amount_local: '1000.00', status: 'confirmed' },
        { id: 'ic3', rec_date: BETWEEN, amount_local: '1000.00', status: 'dismissed' },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('installment_confirmations', 'ic1')!.values.amount_local).toBeCloseTo(2.5, 6);
      expect(updateFor('installment_confirmations', 'ic2')!.values.amount_local).toBeCloseTo(2, 6);
      expect(updateFor('installment_confirmations', 'ic3')!.values.amount_local).toBeCloseTo(2, 6);
    });

    it('recurring_transactions (today): amount', async () => {
      seedRates();
      tables.recurring_transactions = [{ id: 'r1', amount: '1000.00' }];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('recurring_transactions', 'r1')!.values.amount).toBeCloseTo(2.5, 6);
    });

    it('budget lines and income sources: only the lines without their own currency are converted', async () => {
      seedRates();
      tables.budget_expenses = [
        { id: 'be-local', amount: '1000.00', currencyCode: null },
        { id: 'be-cup', amount: '1000.00', currencyCode: 'CUP' },
        { id: 'be-eur', amount: '1000.00', currencyCode: 'EUR' },
      ];
      tables.income_sources = [
        { id: 'is-local', amount: '1000.00', currencyCode: null },
        { id: 'is-cup', amount: '1000.00', currencyCode: 'CUP' },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('budget_expenses', 'be-local')!.values.amount).toBeCloseTo(2.5, 6);
      expect(updateFor('budget_expenses', 'be-cup')).toBeUndefined();
      expect(updateFor('budget_expenses', 'be-eur')).toBeUndefined();
      expect(updateFor('income_sources', 'is-local')!.values.amount).toBeCloseTo(2.5, 6);
      expect(updateFor('income_sources', 'is-cup')).toBeUndefined();
    });

    it('purchase_lists: implicit local budget converted; lists with another currency stay', async () => {
      seedRates();
      tables.purchase_lists = [
        { id: 'pl-local', budget: '1000.00', localCurrencyCode: null },
        { id: 'pl-old', budget: '1000.00', localCurrencyCode: 'CUP' },
        { id: 'pl-eur', budget: '1000.00', localCurrencyCode: 'EUR' },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('purchase_lists', 'pl-local')!.values.budget).toBeCloseTo(2.5, 6);
      const old = updateFor('purchase_lists', 'pl-old')!.values;
      expect(old.budget).toBeCloseTo(2.5, 6);
      expect(old.localCurrencyCode).toBe('USD');
      expect(updateFor('purchase_lists', 'pl-eur')).toBeUndefined();
    });
  });

  describe('rate lookup rule (same as the snapshot lookups)', () => {
    it('a record dated before every rate uses the earliest later rate', async () => {
      rates.push({ fromCurrency: 'CUP', toCurrency: 'USD', rate: RATE_EARLY, date: EARLY });
      tables.transactions = [
        { id: 't1', rec_date: BEFORE_ALL, amount: '1000.00', originalAmount: null, currencyCode: null, exchangeRate: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('transactions', 't1')!.values.amount).toBeCloseTo(1000 * RATE_EARLY, 6);
    });

    it('never uses a later rate when an earlier one exists', async () => {
      rates.push({ fromCurrency: 'CUP', toCurrency: 'USD', rate: RATE_EARLY, date: EARLY });
      rates.push({ fromCurrency: 'CUP', toCurrency: 'USD', rate: 0.5, date: FUTURE });
      tables.transactions = [
        { id: 't1', rec_date: BETWEEN, amount: '1000.00', originalAmount: null, currencyCode: null, exchangeRate: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('transactions', 't1')!.values.amount).toBeCloseTo(2, 6);
    });

    it('uses the inverse rate when only USD → CUP exists', async () => {
      rates.push({ fromCurrency: 'USD', toCurrency: 'CUP', rate: 400, date: EARLY });
      tables.transactions = [
        { id: 't1', rec_date: BETWEEN, amount: '400.00', originalAmount: null, currencyCode: null, exchangeRate: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('transactions', 't1')!.values.amount).toBeCloseTo(1, 6); // 400 / 400
    });

    it('uses the newest on/before rate of the inverse pair', async () => {
      rates.push({ fromCurrency: 'USD', toCurrency: 'CUP', rate: 500, date: EARLY });
      rates.push({ fromCurrency: 'USD', toCurrency: 'CUP', rate: 400, date: MID });
      tables.transactions = [
        { id: 't1', rec_date: AFTER_MID, amount: '400.00', originalAmount: null, currencyCode: null, exchangeRate: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('transactions', 't1')!.values.amount).toBeCloseTo(1, 6);
    });

    it('keeps 12 decimals when multiplying a rate column (1 / 915 is not rounded to 0.0011)', async () => {
      localCurrencyId = 'u'; // old local USD, new local CUP
      rates.push({ fromCurrency: 'CUP', toCurrency: 'USD', rate: 915, date: EARLY });
      tables.household_expenses = [
        { id: 'h1', rec_date: BETWEEN, amount: '1.00', currencyCode: 'EUR', amountLocal: '1.00', exchangeRate: '1.000000000000' },
      ];

      await service.setLocal(HOUSE_ID, 'c');

      expect(updateFor('household_expenses', 'h1')!.values.exchangeRate).toBeCloseTo(1 / 915, 10);
    });
  });

  describe('missing rate aborts the whole change', () => {
    it('throws a Spanish 400 listing what is missing and writes nothing', async () => {
      rates.push({ fromCurrency: 'EUR', toCurrency: 'CUP', rate: 500, date: EARLY });
      tables.transactions = [
        { id: 't1', rec_date: BETWEEN, amount: '1000.00', originalAmount: null, currencyCode: null, exchangeRate: null },
      ];
      tables.debts = [{ id: 'd1', amount: '1000.00', minimumPayment: null, monthlyPayment: null }];
      tables.assets = [{ id: 'a1', value: '1000.00' }];

      let error: any;
      try {
        await service.setLocal(HOUSE_ID, 'u');
      } catch (e) {
        error = e;
      }

      expect(error).toBeInstanceOf(BadRequestException);
      expect(error.message).toContain('CUP → USD');
      expect(error.message).toContain('movimientos');
      expect(error.message).toContain('deudas');
      expect(error.message).toContain('activos');
      expect(rowUpdates).toHaveLength(0);
      expect(savedRates).toHaveLength(0);
      expect(currencyUpdates).toHaveLength(0);
      expect(localCurrencyId).toBe('c');
    });

    it('lists the date used for each missing conversion', async () => {
      tables.transactions = [
        { id: 't1', rec_date: BETWEEN, amount: '1000.00', originalAmount: null, currencyCode: null, exchangeRate: null },
      ];
      tables.debts = [{ id: 'd1', amount: '1000.00', minimumPayment: null, monthlyPayment: null }];

      let message = '';
      try {
        await service.setLocal(HOUSE_ID, 'u');
      } catch (e: any) {
        message = e.message;
      }

      expect(message).toContain(BETWEEN);
      expect(message).toContain(`hoy ${TODAY}`);
    });

    it('switches with no data and no rates: nothing to convert, only the flags flip', async () => {
      await service.setLocal(HOUSE_ID, 'u');

      expect(rowUpdates).toHaveLength(0);
      expect(savedRates).toHaveLength(0);
      expect(localCurrencyId).toBe('u');
    });

    it('caps the missing-rates message to the first 10 entries plus "y N más"', async () => {
      tables.transactions = Array.from({ length: 12 }, (_, i) => ({
        id: `t-miss-${i}`,
        rec_date: shiftDate(BETWEEN, -i),
        amount: '1000.00',
        originalAmount: null,
        currencyCode: null,
        exchangeRate: null,
      }));

      let message = '';
      try {
        await service.setLocal(HOUSE_ID, 'u');
      } catch (e: any) {
        message = e.message;
      }

      expect(message).toContain('y 2 más');
      expect((message.match(/movimientos \(/g) ?? []).length).toBe(10);
      expect(rowUpdates).toHaveLength(0);
      expect(currencyUpdates).toHaveLength(0);
      expect(localCurrencyId).toBe('c');
    });

    it('numeric overflow (numeric(12,2)) throws a Spanish 400 and rolls back all writes', async () => {
      localCurrencyId = 'u'; // old local USD, new local CUP
      rates.push({ fromCurrency: 'USD', toCurrency: 'CUP', rate: 250, date: EARLY });
      tables.debts = [
        { id: 'd-big', amount: '100000000.00', minimumPayment: null, monthlyPayment: null },
      ];

      let error: any;
      try {
        await service.setLocal(HOUSE_ID, 'c');
      } catch (e) {
        error = e;
      }

      expect(error).toBeInstanceOf(BadRequestException);
      expect(error.message).toContain('El importe convertido es demasiado grande');
      expect(rowUpdates).toHaveLength(0);
      expect(savedRates).toHaveLength(0);
      expect(currencyUpdates).toHaveLength(0);
      expect(localCurrencyId).toBe('u');
    });

    it('needs no rate for rows that stay in a foreign currency or are already in the new local', async () => {
      tables.investments = [{ id: 'i-eur', amount: '100.00', currency: 'EUR' }];
      tables.purchase_items = [
        { id: 'p-usd', rec_date: BETWEEN, quantity: '1.00', unitPrice: '10.00', currency: 'USD', amountLocal: '4000.00', exchangeRate: '400.000000000000' },
      ];
      tables.budget_expenses = [{ id: 'be-eur', amount: '1000.00', currencyCode: 'EUR' }];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('purchase_items', 'p-usd')!.values.amountLocal).toBe(10);
      expect(updateFor('investments', 'i-eur')).toBeUndefined();
      expect(updateFor('budget_expenses', 'be-eur')).toBeUndefined();
    });
  });

  describe('guards and transaction boundaries', () => {
    it('runs the conversions, the derived rates and the flag flip in ONE transaction', async () => {
      seedRates();
      tables.transactions = [
        { id: 't1', rec_date: BETWEEN, amount: '1000.00', originalAmount: null, currencyCode: null, exchangeRate: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
      expect(rowUpdates.length).toBeGreaterThan(0);
      expect(currencyUpdates).toEqual([
        { criteria: { house: { id: HOUSE_ID } }, values: { isLocal: false } },
        { criteria: { id: 'u', house: { id: HOUSE_ID } }, values: { isLocal: true } },
      ]);
    });

    it('refuses to switch to a different row with the same code as the current local (L1 == L0)', async () => {
      currencies.push({ id: 'c2', currencyCode: 'CUP', isActive: true });

      await expect(service.setLocal(HOUSE_ID, 'c2')).rejects.toThrow(BadRequestException);
      expect(rowUpdates).toHaveLength(0);
      expect(currencyUpdates).toHaveLength(0);
    });

    it('is a no-op when the target is already the local currency', async () => {
      const result = await service.setLocal(HOUSE_ID, 'c');

      expect(result.id).toBe('c');
      expect(manager.query).not.toHaveBeenCalled();
      expect(currencyUpdates).toHaveLength(0);
    });

    it('is idempotent: repeating the same switch after it committed changes nothing', async () => {
      seedRates();
      tables.transactions = [
        { id: 't1', rec_date: BETWEEN, amount: '1000.00', originalAmount: null, currencyCode: null, exchangeRate: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');
      const afterFirst = rowUpdates.length;
      await service.setLocal(HOUSE_ID, 'u');

      expect(rowUpdates.length).toBe(afterFirst);
    });

    it('locks the house row (pessimistic_write) before reading the current local currency', async () => {
      await service.setLocal(HOUSE_ID, 'u');

      const calls = manager.findOne.mock.calls;
      const lockIdx = calls.findIndex(([entity]) => entity === House);
      const localIdx = calls.findIndex(([entity, opts]) => entity === HouseCurrency && opts.where.isLocal);
      expect(lockIdx).toBeGreaterThanOrEqual(0);
      expect(calls[lockIdx][1]).toEqual({
        where: { id: HOUSE_ID },
        lock: { mode: 'pessimistic_write' },
      });
      expect(localIdx).toBeGreaterThan(lockIdx);
    });

    it('flips isLocal before locking rows, and locks every converted table with SELECT ... FOR UPDATE in a fixed order', async () => {
      await service.setLocal(HOUSE_ID, 'u');

      const selectSql = manager.query.mock.calls
        .map(([sql]) => String(sql))
        .filter((sql) => /^\s*SELECT\b/i.test(sql));
      expect(selectSql.length).toBeGreaterThan(0);
      for (const sql of selectSql) {
        expect(sql).toMatch(/\bFOR UPDATE\b/);
      }
      const tablesInOrder = selectSql.map((sql) => /\bFROM\s+"([a-z_]+)"/i.exec(sql)?.[1]);
      expect(tablesInOrder).toEqual([
        'transactions',
        'household_expenses',
        'purchase_items',
        'debts',
        'debt_payments',
        'credit_cards',
        'loans',
        'cuotas',
        'savings_goals',
        'emergency_funds',
        'expense_categories',
        'assets',
        'net_worth_snapshots',
        'installment_confirmations',
        'recurring_transactions',
        'budget_expenses',
        'income_sources',
        'purchase_lists',
      ]);
      const firstSelectCall = manager.query.mock.invocationCallOrder.find((_, index) =>
        /^\s*SELECT\b/i.test(String(manager.query.mock.calls[index][0])),
      );
      expect(manager.update.mock.invocationCallOrder[0]).toBeLessThan(firstSelectCall!);
    });

    it('throws NotFound when the house does not exist', async () => {
      manager.findOne.mockResolvedValueOnce(null);

      await expect(service.setLocal(HOUSE_ID, 'u')).rejects.toThrow(NotFoundException);
      expect(currencyUpdates).toHaveLength(0);
    });

    it('throws NotFound when the target currency does not exist', async () => {
      await expect(service.setLocal(HOUSE_ID, 'nope')).rejects.toThrow(NotFoundException);
      expect(currencyUpdates).toHaveLength(0);
    });

    it('logs the conversion (there is no audit table in the schema)', async () => {
      seedRates();
      tables.transactions = [
        { id: 't1', rec_date: BETWEEN, amount: '1000.00', originalAmount: null, currencyCode: null, exchangeRate: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect((service as any).logger.log).toHaveBeenCalledWith(expect.stringContaining('CUP → USD'));
    });
  });

  describe('derived rates for the new local currency', () => {
    it('creates X→new and old→new rates dated today from the latest rate', async () => {
      seedRates(); // CUP→USD 0.002 EARLY, 0.0025 MID
      rates.push({ fromCurrency: 'EUR', toCurrency: 'CUP', rate: 500, date: EARLY });

      await service.setLocal(HOUSE_ID, 'u');

      const eurUsd = savedRates.find((r) => r.fromCurrency === 'EUR' && r.toCurrency === 'USD');
      const cupUsd = savedRates.find((r) => r.fromCurrency === 'CUP' && r.toCurrency === 'USD');
      expect(eurUsd).toBeDefined();
      expect(cupUsd).toBeDefined();
      expect(eurUsd!.date).toBe(TODAY);
      expect(cupUsd!.date).toBe(TODAY);
      // rate(USD→CUP) = 1 / 0.0025 = 400; EUR→USD = 500 / 400 = 1.25
      expect(Number(eurUsd!.rate)).toBeCloseTo(1.25, 9);
      expect(Number(cupUsd!.rate)).toBeCloseTo(RATE_MID, 9);
    });

    it('keeps 12 decimals of precision for a small derived rate', async () => {
      localCurrencyId = 'u'; // old local USD, new local CUP
      rates.push({ fromCurrency: 'CUP', toCurrency: 'USD', rate: 915, date: EARLY });

      await service.setLocal(HOUSE_ID, 'c');

      const usdCup = savedRates.find((r) => r.fromCurrency === 'USD' && r.toCurrency === 'CUP');
      expect(Number(usdCup!.rate)).toBeCloseTo(1 / 915, 10);
    });

    it('accepts the inverse old→new rate when deriving the conversion rate', async () => {
      localCurrencyId = 'u'; // old local USD
      rates.push({ fromCurrency: 'USD', toCurrency: 'CUP', rate: 400, date: EARLY });

      await service.setLocal(HOUSE_ID, 'c'); // new local CUP

      const usdCup = savedRates.find((r) => r.fromCurrency === 'USD' && r.toCurrency === 'CUP');
      expect(Number(usdCup!.rate)).toBeCloseTo(400, 4);
    });

    it('uses the newest date across direct and inverse (stale direct 0.01 vs newer inverse 250 -> 0.004) for balances and the saved rate', async () => {
      rates.push({ fromCurrency: 'CUP', toCurrency: 'USD', rate: 0.01, date: EARLY });
      rates.push({ fromCurrency: 'USD', toCurrency: 'CUP', rate: 250, date: MID });
      tables.debts = [
        { id: 'd1', amount: '4000.00', minimumPayment: null, monthlyPayment: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('debts', 'd1')!.values.amount).toBeCloseTo(16, 6); // 4000 / 250
      const saved = savedRates.find((r) => r.fromCurrency === 'CUP' && r.toCurrency === 'USD');
      expect(Number(saved!.rate)).toBeCloseTo(0.004, 12);
      expect(saved!.date).toBe(TODAY);
    });

    it('uses the newest date (tie direct) and keeps a user rate already saved for the same pair and date', async () => {
      rates.push({ fromCurrency: 'CUP', toCurrency: 'USD', rate: 0.01, date: EARLY });
      rates.push({ fromCurrency: 'USD', toCurrency: 'CUP', rate: 250, date: MID });
      const userRate = { fromCurrency: 'CUP', toCurrency: 'USD', rate: 0.0042, date: TODAY };
      rates.push(userRate);
      tables.debts = [
        { id: 'd1', amount: '4000.00', minimumPayment: null, monthlyPayment: null },
      ];

      await service.setLocal(HOUSE_ID, 'u');

      expect(updateFor('debts', 'd1')!.values.amount).toBeCloseTo(16.8, 6); // 4000 * 0.0042 (user's today rate)
      expect(userRate.rate).toBe(0.0042);
      expect(savedRates.find((r) => r.fromCurrency === 'CUP' && r.toCurrency === 'USD' && r.date === TODAY)).toBeUndefined();
    });
  });
});

describe('HouseCurrenciesService FOR SHARE local-currency lookup with a transaction manager', () => {
  const HOUSE_ID = 'house-1';
  const LOCAL = { id: 'cur-cup', currencyCode: 'CUP', isLocal: true, isActive: true };
  const USD_CURRENCY = { id: 'cur-usd', currencyCode: 'USD', isLocal: false, isActive: true };

  let service: HouseCurrenciesService;
  let repo: jest.Mocked<Repository<HouseCurrency>>;
  let ratesRepo: jest.Mocked<Repository<ExchangeRate>>;
  let queryBuilder: { where: jest.Mock; andWhere: jest.Mock; orderBy: jest.Mock; getOne: jest.Mock };

  beforeEach(() => {
    queryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };
    repo = { findOne: jest.fn() } as unknown as jest.Mocked<Repository<HouseCurrency>>;
    ratesRepo = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    } as unknown as jest.Mocked<Repository<ExchangeRate>>;
    service = new HouseCurrenciesService(repo, ratesRepo, {} as any);
  });

  it('takes a FOR SHARE (pessimistic_read) lock on the house currency row when called with a manager', async () => {
    const findOne = jest.fn(async (entity: any, opts: any) => {
      if (entity === HouseCurrency && opts?.where?.isLocal) return LOCAL;
      if (entity === HouseCurrency && opts?.where?.currencyCode) return USD_CURRENCY;
      return null;
    });
    const managerRateRepo = { createQueryBuilder: jest.fn().mockReturnValue(queryBuilder) };
    const manager: any = {
      findOne,
      getRepository: jest.fn().mockReturnValue(managerRateRepo),
    };
    queryBuilder.getOne.mockResolvedValue({ rate: 380 });

    const result = await (service.resolveRateToLocal as any)(HOUSE_ID, 'USD', '2026-01-15', manager);

    expect(result).toEqual({ localCode: 'CUP', rate: 380 });
    expect(findOne).toHaveBeenCalledWith(HouseCurrency, {
      where: { house: { id: HOUSE_ID }, isLocal: true },
      lock: { mode: 'pessimistic_read' },
    });
    expect(repo.findOne).not.toHaveBeenCalled();
    expect(manager.getRepository).toHaveBeenCalledWith(ExchangeRate);
    expect(managerRateRepo.createQueryBuilder).toHaveBeenCalledWith('er');
  });
});
