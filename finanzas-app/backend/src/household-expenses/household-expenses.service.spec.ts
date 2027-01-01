import { Repository } from 'typeorm';
import { HouseholdExpensesService } from './household-expenses.service';
import { HouseholdExpense } from '../database/entities/household-expense.entity';
import { PurchaseList } from '../database/entities/purchase-list.entity';
import { HouseCurrenciesService } from '../house-currencies/house-currencies.service';

/**
 * Unit tests for the write-time multi-currency conversion in
 * HouseholdExpensesService: snapshot math on create/update, the legacy
 * `montoCUP` shim, the hard block on missing rates (nothing persisted),
 * recompute-only-on-relevant-change on update, and `sumLocalForMonth`.
 */
describe('HouseholdExpensesService (multi-currency)', () => {
  let service: HouseholdExpensesService;
  let repo: jest.Mocked<Repository<HouseholdExpense>>;
  let listRepo: jest.Mocked<Repository<PurchaseList>>;
  let houseCurrenciesService: jest.Mocked<HouseCurrenciesService>;

  const HOUSE_ID = 'house-1';

  beforeEach(() => {
    repo = {
      create: jest.fn((data) => data),
      save: jest.fn(async (data) => ({ id: 'expense-1', createdAt: new Date(), ...data })),
      find: jest.fn(),
      findOne: jest.fn(),
      remove: jest.fn(),
    } as unknown as jest.Mocked<Repository<HouseholdExpense>>;

    listRepo = {
      findOne: jest.fn(),
    } as unknown as jest.Mocked<Repository<PurchaseList>>;

    houseCurrenciesService = {
      resolveRateToLocal: jest.fn(),
      findByHouse: jest.fn(),
      getRates: jest.fn(),
    } as unknown as jest.Mocked<HouseCurrenciesService>;

    service = new HouseholdExpensesService(repo, listRepo, houseCurrenciesService);
  });

  describe('create — snapshot math', () => {
    it('computes and persists amountLocal using the resolved rate', async () => {
      houseCurrenciesService.resolveRateToLocal.mockResolvedValue({ localCode: 'CUP', rate: 380 });

      const result = await service.create(
        { fecha: '2026-01-15', descripcion: 'Cena', monto: 10, moneda: 'USD', mes: '2026-01' },
        HOUSE_ID,
      );

      expect(houseCurrenciesService.resolveRateToLocal).toHaveBeenCalledWith(HOUSE_ID, 'USD', '2026-01-15');
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 10, currencyCode: 'USD', exchangeRate: 380, amountLocal: 3800 }),
      );
      expect(result.montoLocal).toBe(3800);
      expect(result.montoCUP).toBe(3800);
    });

    it('normalizes the legacy montoCUP field to moneda=CUP', async () => {
      houseCurrenciesService.resolveRateToLocal.mockResolvedValue({ localCode: 'CUP', rate: 1 });

      await service.create(
        { fecha: '2026-01-15', descripcion: 'Taxi', montoCUP: 500, mes: '2026-01' },
        HOUSE_ID,
      );

      expect(houseCurrenciesService.resolveRateToLocal).toHaveBeenCalledWith(HOUSE_ID, 'CUP', '2026-01-15');
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 500, currencyCode: 'CUP', amountLocal: 500 }),
      );
    });

    it('does not persist any row when no exchange rate is configured (hard block)', async () => {
      houseCurrenciesService.resolveRateToLocal.mockRejectedValue(new Error('No hay tasa de cambio'));

      await expect(
        service.create(
          { fecha: '2026-01-15', descripcion: 'Cena', monto: 10, moneda: 'EUR', mes: '2026-01' },
          HOUSE_ID,
        ),
      ).rejects.toThrow('No hay tasa de cambio');

      expect(repo.save).not.toHaveBeenCalled();
      expect(repo.create).not.toHaveBeenCalled();
    });
  });

  describe('update — recompute only on relevant changes', () => {
    const existing = {
      id: 'expense-1',
      date: '2026-01-10',
      description: 'Old',
      category: 'Otros',
      amount: 10,
      currencyCode: 'USD',
      exchangeRate: 380,
      amountLocal: 3800,
      place: null,
      month: '2026-01',
    } as unknown as HouseholdExpense;

    it('recomputes the snapshot when monto changes', async () => {
      repo.findOne.mockResolvedValue({ ...existing });
      houseCurrenciesService.resolveRateToLocal.mockResolvedValue({ localCode: 'CUP', rate: 380 });

      await service.update('expense-1', HOUSE_ID, { monto: 20 });

      expect(houseCurrenciesService.resolveRateToLocal).toHaveBeenCalled();
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 20, amountLocal: 7600 }),
      );
    });

    it('does not recompute (or call resolveRateToLocal) when only lugar changes', async () => {
      repo.findOne.mockResolvedValue({ ...existing });

      await service.update('expense-1', HOUSE_ID, { lugar: 'Nuevo lugar' });

      expect(houseCurrenciesService.resolveRateToLocal).not.toHaveBeenCalled();
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 10, amountLocal: 3800, place: 'Nuevo lugar' }),
      );
    });

    it('keeps the stored snapshot when amount, currency and date are sent unchanged', async () => {
      repo.findOne.mockResolvedValue({ ...existing });

      await service.update('expense-1', HOUSE_ID, {
        monto: 10,
        moneda: 'USD',
        fecha: '2026-01-10',
        descripcion: 'Nueva descripción',
      });

      expect(houseCurrenciesService.resolveRateToLocal).not.toHaveBeenCalled();
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 10,
          currencyCode: 'USD',
          exchangeRate: 380,
          amountLocal: 3800,
          description: 'Nueva descripción',
        }),
      );
    });
  });

  describe('sumLocalForMonth', () => {
    it('sums amountLocal across a house month', async () => {
      repo.find.mockResolvedValue([
        { amountLocal: 100 } as HouseholdExpense,
        { amountLocal: 250.5 } as HouseholdExpense,
      ]);

      const total = await service.sumLocalForMonth(HOUSE_ID, '2026-01');

      expect(total).toBe(350.5);
    });
  });

  describe('sumLocalSpendingForMonth', () => {
    it('sums Salidas plus Compras converted to local currency with the house rates', async () => {
      repo.find.mockResolvedValue([{ amountLocal: 500 } as HouseholdExpense]);
      listRepo.findOne.mockResolvedValue({
        items: [
          { lugar: 'Agro', unitPrice: 10, quantity: 2, currency: 'USD' },
          { lugar: 'Agro', unitPrice: 100, quantity: 1, currency: 'CUP' },
        ],
      } as any);
      houseCurrenciesService.findByHouse.mockResolvedValue([
        { currencyCode: 'CUP', isLocal: true },
        { currencyCode: 'USD', isLocal: false },
      ] as any);
      houseCurrenciesService.getRates.mockResolvedValue({ CUP: 1, USD: 380 });

      const total = await service.sumLocalSpendingForMonth(HOUSE_ID, '2026-11');

      // 20 USD × 380 = 7600 + 100 CUP + 500 salida = 8200
      expect(total).toBe(8200);
    });

    it('returns 0 for a month with no purchases or Salidas and for a house without houseId', async () => {
      repo.find.mockResolvedValue([]);
      listRepo.findOne.mockResolvedValue(null as any);
      houseCurrenciesService.findByHouse.mockResolvedValue([] as any);
      houseCurrenciesService.getRates.mockResolvedValue({});

      expect(await service.sumLocalSpendingForMonth(HOUSE_ID, '2026-11')).toBe(0);
      expect(await service.sumLocalSpendingForMonth('', '2026-11')).toBe(0);
    });
  });
});

/**
 * S4: household_expenses.month always derives from its own fecha, and date
 * inputs are normalized to YYYY-MM-DD in America/Havana before storing.
 */
describe('HouseholdExpensesService (date normalization and month from fecha)', () => {
  let service: HouseholdExpensesService;
  let repo: jest.Mocked<Repository<HouseholdExpense>>;
  let listRepo: jest.Mocked<Repository<PurchaseList>>;
  let houseCurrenciesService: jest.Mocked<HouseCurrenciesService>;

  const HOUSE_ID = 'house-1';

  beforeEach(() => {
    repo = {
      create: jest.fn((data) => data),
      save: jest.fn(async (data) => ({ id: 'expense-1', createdAt: new Date(), ...data })),
      find: jest.fn(),
      findOne: jest.fn(),
      remove: jest.fn(),
    } as unknown as jest.Mocked<Repository<HouseholdExpense>>;

    listRepo = { findOne: jest.fn() } as unknown as jest.Mocked<Repository<PurchaseList>>;

    houseCurrenciesService = {
      resolveRateToLocal: jest.fn().mockResolvedValue({ localCode: 'CUP', rate: 1 }),
      findByHouse: jest.fn(),
      getRates: jest.fn(),
    } as unknown as jest.Mocked<HouseCurrenciesService>;

    service = new HouseholdExpensesService(repo, listRepo, houseCurrenciesService);
  });

  it('derives month from fecha on create and ignores a mismatching client mes', async () => {
    const result = await service.create(
      { fecha: '2026-01-15', descripcion: 'Cena', monto: 100, moneda: 'CUP', mes: '2026-03' },
      HOUSE_ID,
    );

    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2026-01-15', month: '2026-01' }),
    );
    expect(result.mes).toBe('2026-01');
  });

  it('normalizes an ISO timestamp on create and derives month from the Havana date', async () => {
    await service.create(
      { fecha: '2026-02-01T02:00:00Z', descripcion: 'Cena', monto: 100, moneda: 'CUP', mes: '2026-02' },
      HOUSE_ID,
    );

    expect(houseCurrenciesService.resolveRateToLocal).toHaveBeenCalledWith(HOUSE_ID, 'CUP', '2026-01-31');
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2026-01-31', month: '2026-01' }),
    );
  });

  it('recomputes month and normalizes the date when fecha changes on update', async () => {
    repo.findOne.mockResolvedValue({
      id: 'expense-1',
      date: '2026-01-10',
      description: 'Old',
      category: 'Otros',
      amount: 100,
      currencyCode: 'CUP',
      exchangeRate: 1,
      amountLocal: 100,
      place: null,
      month: '2026-01',
    } as unknown as HouseholdExpense);

    const result = await service.update('expense-1', HOUSE_ID, {
      fecha: '2026-03-05',
      mes: '2026-01',
    });

    expect(houseCurrenciesService.resolveRateToLocal).toHaveBeenCalledWith(HOUSE_ID, 'CUP', '2026-03-05');
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2026-03-05', month: '2026-03' }),
    );
    expect(result.mes).toBe('2026-03');
  });

  it('normalizes an ISO timestamp fecha on update before deriving the month', async () => {
    repo.findOne.mockResolvedValue({
      id: 'expense-1',
      date: '2026-01-10',
      description: 'Old',
      category: 'Otros',
      amount: 100,
      currencyCode: 'CUP',
      exchangeRate: 1,
      amountLocal: 100,
      place: null,
      month: '2026-01',
    } as unknown as HouseholdExpense);

    const result = await service.update('expense-1', HOUSE_ID, { fecha: '2026-02-01T02:00:00Z' });

    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2026-01-31', month: '2026-01' }),
    );
    expect(result.fecha).toBe('2026-01-31');
  });

  it('ignores a mismatching client mes on update when fecha does not change', async () => {
    repo.findOne.mockResolvedValue({
      id: 'expense-1',
      date: '2026-01-10',
      description: 'Old',
      category: 'Otros',
      amount: 100,
      currencyCode: 'CUP',
      exchangeRate: 1,
      amountLocal: 100,
      place: null,
      month: '2026-01',
    } as unknown as HouseholdExpense);

    const result = await service.update('expense-1', HOUSE_ID, { lugar: 'Nuevo', mes: '2026-05' });

    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2026-01-10', month: '2026-01' }),
    );
    expect(result.mes).toBe('2026-01');
  });
});
