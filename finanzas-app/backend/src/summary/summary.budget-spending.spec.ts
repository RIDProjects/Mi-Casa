import { BadRequestException } from '@nestjs/common';
import { SummaryService } from './summary.service';

/** Real spend per budget category for a month (read-only, local currency). */
describe('SummaryService.getBudgetSpending', () => {
  const HOUSE = 'house-1';
  const MONTH = '2026-11';

  const tx = (categoria: string | null, monto: number, tipo = 'gasto') => ({ tipo, categoria, monto });

  function build(opts: {
    categories?: { id: string; name: string }[] | null;
    transactions?: any[];
    compras?: number;
    salidas?: number;
  } = {}) {
    const categories = opts.categories === undefined
      ? [{ id: 'c-comida', name: 'Comida' }, { id: 'c-salud', name: 'Salud' }, { id: 'c-transp', name: 'Transporte' }]
      : opts.categories;
    const budgetService = {
      findByHouse: jest.fn().mockResolvedValue(categories === null ? [] : [{ id: 'b1', categories }]),
    } as any;
    const transactionsService = { findByMonth: jest.fn().mockResolvedValue(opts.transactions ?? []) } as any;
    const householdExpensesService = {
      getMonthData: jest.fn().mockResolvedValue({ totalCompras: opts.compras ?? 0, totalSalidas: opts.salidas ?? 0 }),
    } as any;
    const service = new SummaryService(
      budgetService, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
      transactionsService, {} as any, {} as any, householdExpensesService, {} as any,
    );
    return { service, transactionsService, householdExpensesService };
  }

  it('sums gasto movements by budget category name, ignoring case, spaces and income', async () => {
    const { service, transactionsService } = build({
      transactions: [tx('Salud', 3000), tx(' salud ', 5100), tx('Transporte', 2400), tx('Salud', 9999, 'ingreso_fijo')],
    });
    const r = await service.getBudgetSpending(HOUSE, MONTH);
    expect(transactionsService.findByMonth).toHaveBeenCalledWith(HOUSE, 2026, 11);
    expect(r.categories).toEqual([
      { categoryId: 'c-comida', name: 'Comida', spent: 0 },
      { categoryId: 'c-salud', name: 'Salud', spent: 8100 },
      { categoryId: 'c-transp', name: 'Transporte', spent: 2400 },
    ]);
    expect(r.unassigned).toBe(0);
    expect(r.total).toBe(10500);
  });

  it('adds the month market purchases and Salidas to the Comida category', async () => {
    const { service, householdExpensesService } = build({
      transactions: [tx('Comida', 1000)],
      compras: 8520,
      salidas: 3000,
    });
    const r = await service.getBudgetSpending(HOUSE, MONTH);
    expect(householdExpensesService.getMonthData).toHaveBeenCalledWith(HOUSE, MONTH);
    expect(r.categories.find((c) => c.name === 'Comida')!.spent).toBe(12520);
    expect(r.total).toBe(12520);
  });

  it('reports movements with no matching budget category as unassigned', async () => {
    const { service } = build({ transactions: [tx('Hogar', 1850), tx(null, 200), tx('Salud', 100)] });
    const r = await service.getBudgetSpending(HOUSE, MONTH);
    expect(r.unassigned).toBe(2050);
    expect(r.categories.find((c) => c.name === 'Salud')!.spent).toBe(100);
    expect(r.total).toBe(2150);
  });

  it('puts purchases and Salidas in unassigned when the budget has no Comida category', async () => {
    const { service } = build({ categories: [{ id: 'c-salud', name: 'Salud' }], compras: 500, salidas: 250 });
    const r = await service.getBudgetSpending(HOUSE, MONTH);
    expect(r.unassigned).toBe(750);
    expect(r.total).toBe(750);
  });

  it('works without any budget: everything is unassigned and categories is empty', async () => {
    const { service } = build({ categories: null, transactions: [tx('Salud', 40)], compras: 10 });
    const r = await service.getBudgetSpending(HOUSE, MONTH);
    expect(r.categories).toEqual([]);
    expect(r.unassigned).toBe(50);
  });

  it('counts a spend once when two budget categories share the same name', async () => {
    const { service } = build({
      categories: [{ id: 'a', name: 'Salud' }, { id: 'b', name: 'salud' }, { id: 'c', name: 'Comida' }],
      transactions: [tx('Salud', 3000)],
      compras: 1000,
    });
    const r = await service.getBudgetSpending(HOUSE, MONTH);
    expect(r.categories.map((c) => c.spent)).toEqual([3000, 0, 1000]);
    expect(r.total).toBe(4000);
  });

  it('rounds to two decimals', async () => {
    const { service } = build({ transactions: [tx('Salud', 0.1), tx('Salud', 0.2)] });
    const r = await service.getBudgetSpending(HOUSE, MONTH);
    expect(r.categories.find((c) => c.name === 'Salud')!.spent).toBe(0.3);
  });

  it('rejects a month that is not YYYY-MM', async () => {
    const { service } = build();
    await expect(service.getBudgetSpending(HOUSE, '2026-13')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.getBudgetSpending(HOUSE, 'noviembre')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns an empty month for a user without a house', async () => {
    const { service, transactionsService } = build();
    const r = await service.getBudgetSpending('', MONTH);
    expect(r).toEqual({ month: MONTH, categories: [], unassigned: 0, total: 0 });
    expect(transactionsService.findByMonth).not.toHaveBeenCalled();
  });
});
