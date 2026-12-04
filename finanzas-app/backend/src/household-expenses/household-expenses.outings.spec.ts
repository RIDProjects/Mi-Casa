import { HouseholdExpensesService } from './household-expenses.service';

describe('HouseholdExpensesService outings budget', () => {
  const HOUSE = 'house-1';
  const MONTH = '2026-11';

  const exp = (over: any) => ({
    id: over.id ?? 'e', date: '2026-11-03', description: 'x', category: 'Salidas', amount: 0,
    currencyCode: 'CUP', exchangeRate: 1, amountLocal: 0, place: null, month: MONTH, createdAt: new Date(), ...over,
  });

  function build(opts: { rows?: any[]; budget?: number | null; currencies?: any[]; rates?: Record<string, number | null> } = {}) {
    const rows = opts.rows ?? [];
    const repo: any = {
      create: jest.fn((d) => d),
      save: jest.fn(async (d) => {
        const saved = { id: 'new', createdAt: new Date(), ...d };
        rows.push(saved);
        return saved;
      }),
      find: jest.fn(async () => rows),
      findOne: jest.fn(),
    };
    const listRepo: any = { findOne: jest.fn().mockResolvedValue(null) };
    const currencies: any = {
      resolveRateToLocal: jest.fn().mockResolvedValue({ localCode: 'CUP', rate: 1 }),
      findByHouse: jest.fn().mockResolvedValue(opts.currencies ?? [{ currencyCode: 'CUP', isLocal: true, symbol: '$' }]),
      getRates: jest.fn().mockResolvedValue(opts.rates ?? { CUP: 1 }),
    };
    const budget: any = {
      getOutingsBudget: jest.fn().mockResolvedValue(opts.budget === undefined ? 100 : opts.budget),
    };
    const service = new HouseholdExpensesService(repo, listRepo, currencies, budget);
    return { service, repo, budget };
  }

  it('stores the note of an outing, returns it, and keeps it when an update omits it', async () => {
    const { service, repo } = build();
    await service.create({ fecha: '2026-11-05', descripcion: 'Cena', monto: 10, moneda: 'CUP', mes: MONTH, notas: 'cumple de Ana' }, HOUSE);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ notes: 'cumple de Ana' }));

    const existing: any = exp({ id: 'e1', notes: 'cumple de Ana', amount: 10, amountLocal: 10 });
    repo.findOne.mockResolvedValue(existing);
    const kept: any = await service.update('e1', HOUSE, { descripcion: 'Cena 2' });
    expect(kept.notas).toBe('cumple de Ana');
    const changed: any = await service.update('e1', HOUSE, { notas: 'otra' });
    expect(changed.notas).toBe('otra');
  });

  it('saves a manual expense without a category as Salidas', async () => {
    const { service, repo } = build();
    await service.create({ fecha: '2026-11-05', descripcion: 'Cena', monto: 10, moneda: 'CUP', mes: MONTH }, HOUSE);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ category: 'Salidas' }));
  });

  const create = (s: HouseholdExpensesService, categoria: string, monto: number) =>
    s.create({ fecha: '2026-11-05', descripcion: 'Cena', categoria, monto, moneda: 'CUP', mes: MONTH }, HOUSE);

  it('sends each currency with its rate to the local currency, so clients can compare an outing in USD with the budget', async () => {
    const { service } = build({
      currencies: [
        { currencyCode: 'CUP', isLocal: true, symbol: '$' },
        { currencyCode: 'USD', isLocal: false, symbol: 'US$' },
        { currencyCode: 'EUR', isLocal: false, symbol: '€' },
      ],
      rates: { CUP: 1, USD: 985, EUR: null },
    });
    const data: any = await service.getMonthData(HOUSE, MONTH);
    expect(data.monedas).toEqual([
      { code: 'CUP', symbol: '$', tasa: 1 },
      { code: 'USD', symbol: 'US$', tasa: 985 },
      { code: 'EUR', symbol: '€', tasa: null },
    ]);
  });

  it('splits the month into outings (category Salidas) and other expenses, with the budget on the outings', async () => {
    const { service } = build({
      rows: [
        exp({ id: 'a', category: 'Salidas', amountLocal: 30 }),
        exp({ id: 'b', category: 'Transporte', amountLocal: 20 }),
        exp({ id: 'c', category: 'Salidas', amountLocal: 25 }),
      ],
    });
    const data: any = await service.getMonthData(HOUSE, MONTH);

    expect(data.outings.items.map((i: any) => i.id)).toEqual(['a', 'c']);
    expect(data.outings).toMatchObject({ total: 55, budget: 100, remaining: 45, exceeded: false });
    expect(data.otros.items.map((i: any) => i.id)).toEqual(['b']);
    expect(data.otros.total).toBe(20);
  });

  it('keeps the legacy fields: salidas holds every manual expense and totalSalidas their sum', async () => {
    const { service } = build({ rows: [exp({ id: 'a', amountLocal: 30 }), exp({ id: 'b', category: 'Hogar', amountLocal: 20 })] });
    const data: any = await service.getMonthData(HOUSE, MONTH);
    expect(data.salidas).toHaveLength(2);
    expect(data.totalSalidas).toBe(50);
  });

  it('flags the outings as exceeded and reports how much, and has no limit without a budget', async () => {
    const over: any = await build({ rows: [exp({ amountLocal: 130 })] }).service.getMonthData(HOUSE, MONTH);
    expect(over.outings).toMatchObject({ budget: 100, remaining: -30, exceeded: true });
    const none: any = await build({ rows: [exp({ amountLocal: 130 })], budget: null }).service.getMonthData(HOUSE, MONTH);
    expect(none.outings).toMatchObject({ budget: null, remaining: null, exceeded: false });
  });

  it('warns on create when an outing pushes the month past the budget, and still saves it', async () => {
    const { service, repo } = build({ rows: [exp({ amountLocal: 80 })] });
    const result: any = await create(service, 'Salidas', 50);
    expect(repo.save).toHaveBeenCalled();
    expect(result.budgetWarning).toEqual({ budget: 100, spent: 130, exceededBy: 30 });
  });

  it('gives no warning within the budget, for other categories, or without a budget', async () => {
    expect(((await create(build({ rows: [exp({ amountLocal: 10 })] }).service, 'Salidas', 20)) as any).budgetWarning).toBeNull();
    expect(((await create(build({ rows: [exp({ amountLocal: 90 })] }).service, 'Transporte', 500)) as any).budgetWarning).toBeNull();
    expect(((await create(build({ rows: [], budget: null }).service, 'Salidas', 500)) as any).budgetWarning).toBeNull();
  });
});
