import { PurchasesService } from './purchases.service';

describe('PurchasesService budget sync', () => {
  function build(lists: any[], shoppingBudget: number | null = 500) {
    const listRepo: any = {
      find: jest.fn().mockResolvedValue(lists),
      findOne: jest.fn(async () => lists[0]),
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => x),
    };
    const budgetService: any = { getShoppingBudget: jest.fn().mockResolvedValue(shoppingBudget) };
    const service = new PurchasesService(listRepo, {} as any, budgetService);
    return { service, listRepo, budgetService };
  }
  const items = [{ quantity: 2, unitPrice: 100, status: 'pending' }];
  const mk = (over: any = {}) => ({ id: 'l1', budget: 100, items, ...over });

  it('uses the shopping budget from the budget module', async () => {
    const { service } = build([mk()]);
    const res: any = await service.findOneList('l1', 'h1');
    expect(res.budget).toBe(500);
    expect(res.budgetSynced).toBe(true);
    expect(res.summary.budget).toBe(500);
    expect(res.summary.remaining).toBe(300);
  });

  it('has no budget when the budget module defines none (the stored value is ignored)', async () => {
    const { service } = build([mk()], null);
    const res: any = await service.findOneList('l1', 'h1');
    expect(res.budget).toBe(0);
    expect(res.budgetSynced).toBe(false);
    expect(res.summary.budget).toBe(0);
    expect(res.summary.remaining).toBeNull();
  });

  it('findAllLists resolves the shopping budget once for several lists', async () => {
    const { service, budgetService } = build([mk({ id: 'a' }), mk({ id: 'b' }), mk({ id: 'c' })]);
    const res: any[] = await service.findAllLists('h1');
    expect(budgetService.getShoppingBudget).toHaveBeenCalledTimes(1);
    expect(res.map((l) => l.budget)).toEqual([500, 500, 500]);
  });

  it('findAllLists does not query the budget when there are no lists', async () => {
    const { service, budgetService } = build([]);
    await service.findAllLists('h1');
    expect(budgetService.getShoppingBudget).not.toHaveBeenCalled();
  });

  it('updateList ignores dto.budget while the budget module provides one', async () => {
    const list = mk();
    const { service, listRepo } = build([list]);
    await service.updateList('l1', 'h1', { name: 'n', budget: 999 });
    expect(listRepo.save.mock.calls[0][0].budget).toBe(100);
    expect(listRepo.save.mock.calls[0][0].name).toBe('n');
  });

  it('updateList ignores dto.budget even when the budget module has none', async () => {
    const list = mk();
    const { service, listRepo } = build([list], null);
    await service.updateList('l1', 'h1', { name: 'n', budget: 999 });
    expect(listRepo.save.mock.calls[0][0].budget).toBe(100);
  });
});

describe('PurchasesService frozen rate snapshots (S7)', () => {
  const HOUSE = 'house-1';
  const LIST = 'list-1';

  function build(options: {
    items?: any[];
    storedItem?: any;
    currentRates?: Record<string, number | null>;
    snapshotRate?: { localCode: string; rate: number; usedLaterRate?: boolean } | null;
  } = {}) {
    let rates = options.currentRates ?? { CUP: 1, USD: 380 };
    const listRepo: any = {
      find: jest.fn(async () => [{ id: LIST, budget: 0, items: options.items ?? [] }]),
      findOne: jest.fn(async () => ({ id: LIST, budget: 0, house: { id: HOUSE }, items: options.items ?? [] })),
    };
    const saved: any[] = [];
    const itemRepo: any = {
      create: jest.fn((x: any) => x),
      save: jest.fn(async (x: any) => {
        const row = { id: 'item-1', createdAt: new Date('2026-01-15T15:00:00Z'), ...x };
        saved.push(row);
        return row;
      }),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(() => {
        const qb: any = {
          innerJoin: jest.fn(() => qb),
          where: jest.fn(() => qb),
          getOne: jest.fn(async () => options.storedItem),
        };
        return qb;
      }),
    };
    const budgetService: any = { getShoppingBudget: jest.fn().mockResolvedValue(0) };
    const currencies: any = {
      getRates: jest.fn(async () => rates),
      resolveSnapshotRate: jest.fn(async () =>
        options.snapshotRate === undefined
          ? { localCode: 'CUP', rate: 380, usedLaterRate: false }
          : options.snapshotRate,
      ),
    };
    const service = new PurchasesService(listRepo, itemRepo, budgetService, currencies);
    return {
      service,
      itemRepo,
      currencies,
      saved,
      setRates: (next: Record<string, number | null>) => { rates = next; },
    };
  }

  it('stores amountLocal and exchangeRate on create using the rate for the item date', async () => {
    const { service, itemRepo, currencies } = build();

    await service.addItem(LIST, HOUSE, { name: 'Arroz', quantity: 2, unitPrice: 10, currency: 'USD' });

    expect(currencies.resolveSnapshotRate).toHaveBeenCalledWith(
      HOUSE, 'USD', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    );
    expect(itemRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ amountLocal: 7600, exchangeRate: 380 }),
    );
  });

  it('stores rate 1 for local-currency items (local code or no currency)', async () => {
    const { service, itemRepo, currencies } = build({
      snapshotRate: { localCode: 'CUP', rate: 1, usedLaterRate: false },
    });

    await service.addItem(LIST, HOUSE, { name: 'Pan', quantity: 3, unitPrice: 50, currency: 'CUP' });
    await service.addItem(LIST, HOUSE, { name: 'Agua', quantity: 1, unitPrice: 20 });

    expect(currencies.resolveSnapshotRate).toHaveBeenCalledWith(HOUSE, 'CUP', expect.any(String));
    expect(currencies.resolveSnapshotRate).toHaveBeenCalledWith(HOUSE, undefined, expect.any(String));
    expect(itemRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ amountLocal: 150, exchangeRate: 1 }),
    );
    expect(itemRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ amountLocal: 20, exchangeRate: 1 }),
    );
  });

  it('keeps the past month total unchanged when the latest rate changes later', async () => {
    const { service, setRates, saved } = build({ items: [] });
    await service.addItem(LIST, HOUSE, { name: 'Arroz', quantity: 2, unitPrice: 10, currency: 'USD' });

    // Today's rate is updated after the purchase was recorded.
    setRates({ CUP: 1, USD: 500 });
    const list = { id: LIST, budget: 0, items: saved };
    const summary = (service as any).calcSummary(list, await (service as any).getRates(HOUSE));

    expect(summary.total).toBe(7600);
  });

  it('findAllLists exposes the stored amountLocal snapshot on each item response', async () => {
    const { service } = build({
      items: [{
        id: 'item-1', name: 'Arroz', quantity: 2, unitPrice: 10, currency: 'USD',
        amountLocal: 7600, exchangeRate: 380, status: 'pending',
      }],
      currentRates: { CUP: 1, USD: 500 },
    });

    const lists: any[] = await service.findAllLists(HOUSE);

    expect(lists[0].items[0]).toEqual(expect.objectContaining({ amountLocal: 7600, exchangeRate: 380 }));
  });

  it('summary prefers the stored amountLocal over read-time conversion', async () => {
    const service = build({
      items: [{ quantity: 2, unitPrice: 10, currency: 'USD', amountLocal: 7600, exchangeRate: 380, status: 'pending' }],
      currentRates: { CUP: 1, USD: 500 },
    }).service;

    const res: any = await service.findOneList(LIST, HOUSE);

    expect(res.summary.total).toBe(7600);
  });

  it('update without amount/currency/date change keeps the stored snapshot', async () => {
    const storedItem = {
      id: 'item-1', name: 'Arroz', quantity: 2, unitPrice: 10, currency: 'USD',
      amountLocal: 7600, exchangeRate: 380, createdAt: new Date('2026-01-15T15:00:00Z'), list: { id: LIST, house: { id: HOUSE } },
    };
    const { service, itemRepo, currencies } = build({ storedItem });

    await service.updateItem('item-1', HOUSE, { name: 'Arroz integral' });

    expect(currencies.resolveSnapshotRate).not.toHaveBeenCalled();
    expect(itemRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ amountLocal: 7600, exchangeRate: 380, name: 'Arroz integral' }),
    );
  });

  it('update recomputes the snapshot only when amount, currency or date changes', async () => {
    const storedItem = {
      id: 'item-1', name: 'Arroz', quantity: 2, unitPrice: 10, currency: 'USD',
      amountLocal: 7600, exchangeRate: 380, createdAt: new Date('2026-01-15T15:00:00Z'), list: { id: LIST, house: { id: HOUSE } },
    };
    const { service, itemRepo, currencies } = build({
      storedItem,
      snapshotRate: { localCode: 'CUP', rate: 400, usedLaterRate: false },
    });

    await service.updateItem('item-1', HOUSE, { quantity: 3 });

    expect(currencies.resolveSnapshotRate).toHaveBeenCalledWith(HOUSE, 'USD', '2026-01-15');
    expect(itemRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ amountLocal: 12000, exchangeRate: 400 }),
    );
  });
});

describe('PurchasesService multi-currency summary', () => {
  const build = (items: any[], rates?: Record<string, number | null>) => {
    const listRepo: any = {
      find: jest.fn().mockResolvedValue([{ id: 'l1', budget: 0, items }]),
      findOne: jest.fn(async () => ({ id: 'l1', budget: 0, items })),
    };
    const budgetService: any = { getShoppingBudget: jest.fn().mockResolvedValue(150) };
    const currencies: any = rates ? { getRates: jest.fn().mockResolvedValue(rates) } : undefined;
    return new PurchasesService(listRepo, {} as any, budgetService, currencies);
  };
  const item = (quantity: number, unitPrice: number, currency: string | null) => ({
    quantity, unitPrice, currency, status: 'pending',
  });

  it('converts each item to the local currency instead of summing raw amounts', async () => {
    // local USD; 450 CUP = 1 USD (rate CUP -> USD = 1/450)
    const service = build(
      [item(1, 3, 'USD'), item(2, 900, 'CUP'), item(1, 450, null)],
      { USD: 1, CUP: 1 / 450 },
    );
    const res: any = await service.findOneList('l1', 'h1');
    expect(res.summary.total).toBeCloseTo(3 + 4 + 450, 5);
    expect(res.summary.missingRates).toEqual([]);
  });

  it('leaves out items whose currency has no rate and reports them', async () => {
    const service = build([item(1, 10, 'USD'), item(1, 500, 'EUR')], { USD: 1, EUR: null });
    const [res]: any[] = await service.findAllLists('h1');
    expect(res.summary.total).toBe(10);
    expect(res.summary.remaining).toBe(140);
    expect(res.summary.missingRates).toEqual(['EUR']);
  });

  it('keeps raw sums when no rates are available', async () => {
    const res: any = await build([item(1, 10, 'USD'), item(1, 5, 'CUP')]).findOneList('l1', 'h1');
    expect(res.summary.total).toBe(15);
    expect(res.summary.missingRates).toEqual([]);
  });
});
