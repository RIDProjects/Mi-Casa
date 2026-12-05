import { ConflictException } from '@nestjs/common';
import { BudgetService } from './budget.service';

/** The mobile app may send the same budget line twice (offline queue, lost answer): it must leave one row. */
describe('BudgetService client ids', () => {
  const HOUSE = 'house-1';
  const ID = '0b0b6e0e-5a63-4f3a-9f55-3d2f2d6a1c11';
  const noop = {} as any;

  const repoOf = (stored: any) => ({
    create: jest.fn((d: any) => d),
    save: jest.fn(async (d: any) => ({ ...d })),
    findOne: jest.fn().mockResolvedValue(stored),
  });

  const build = (opts: { income?: any; category?: any; expense?: any } = {}) => {
    const budgetRepo: any = { findOne: jest.fn().mockResolvedValue({ id: 'b1' }) };
    const incomeRepo = repoOf(opts.income ?? null);
    const categoryRepo: any = repoOf(opts.category ?? null);
    const expenseRepo: any = { ...repoOf(opts.expense ?? null), count: jest.fn().mockResolvedValue(0) };
    categoryRepo.createQueryBuilder = jest.fn(() => {
      const qb: any = {};
      for (const m of ['innerJoinAndSelect', 'innerJoin', 'where']) qb[m] = jest.fn(() => qb);
      qb.getOne = jest.fn().mockResolvedValue({ id: 'c1', name: 'Ocio', budget: { id: 'b1' } });
      return qb;
    });
    const service = new BudgetService(budgetRepo, categoryRepo, expenseRepo, incomeRepo as any, noop, noop, noop, noop);
    const s: any = service;
    s.resolveLineCurrency = jest.fn().mockResolvedValue(undefined);
    s.hasNoIncome = jest.fn().mockResolvedValue(false);
    s.ensureDerivedPlan = jest.fn().mockResolvedValue(undefined);
    s.refreshFiGoalIfExists = jest.fn().mockResolvedValue(undefined);
    return { service, incomeRepo, categoryRepo, expenseRepo, s };
  };

  describe('addIncome', () => {
    const dto: any = { id: ID, name: 'Sueldo', amount: 100 };

    it('stores the line under the id the app generated', async () => {
      const { service, incomeRepo } = build();
      await service.addIncome('b1', HOUSE, dto);
      expect(incomeRepo.create).toHaveBeenCalledWith(expect.objectContaining({ id: ID, budget: { id: 'b1' } }));
    });

    it('sending it again returns the stored line and does none of the first-income work', async () => {
      const stored = { id: ID, budget: { id: 'b1', house: { id: HOUSE } } };
      const { service, incomeRepo, s } = build({ income: stored });
      expect(await service.addIncome('b1', HOUSE, dto)).toBe(stored);
      expect(incomeRepo.save).not.toHaveBeenCalled();
      expect(s.ensureDerivedPlan).not.toHaveBeenCalled();
      expect(s.refreshFiGoalIfExists).not.toHaveBeenCalled();
    });

    it('refuses an id that belongs to another house', async () => {
      const { service, incomeRepo } = build({ income: { id: ID, budget: { id: 'b9', house: { id: 'other' } } } });
      await expect(service.addIncome('b1', HOUSE, dto)).rejects.toBeInstanceOf(ConflictException);
      expect(incomeRepo.save).not.toHaveBeenCalled();
    });

    it('without an id it behaves as before (no lookup)', async () => {
      const { service, incomeRepo } = build();
      await service.addIncome('b1', HOUSE, { name: 'Sueldo', amount: 100 } as any);
      expect(incomeRepo.findOne).not.toHaveBeenCalled();
      expect(incomeRepo.save).toHaveBeenCalled();
    });
  });

  describe('addCategory', () => {
    const dto: any = { id: ID, name: 'Ocio' };

    it('stores the category under the id the app generated', async () => {
      const { service, categoryRepo } = build();
      await service.addCategory('b1', HOUSE, dto);
      expect(categoryRepo.create).toHaveBeenCalledWith(expect.objectContaining({ id: ID, budget: { id: 'b1' } }));
    });

    it('sending it again returns the stored category', async () => {
      const stored = { id: ID, budget: { id: 'b1', house: { id: HOUSE } } };
      const { service, categoryRepo } = build({ category: stored });
      expect(await service.addCategory('b1', HOUSE, dto)).toBe(stored);
      expect(categoryRepo.save).not.toHaveBeenCalled();
    });

    it('refuses an id that belongs to another house', async () => {
      const { service } = build({ category: { id: ID, budget: { house: { id: 'other' } } } });
      await expect(service.addCategory('b1', HOUSE, dto)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('addExpense', () => {
    const dto: any = { id: ID, name: 'Cine', amount: 20 };

    it('stores the expense under the id the app generated', async () => {
      const { service, expenseRepo } = build();
      await service.addExpense('c1', HOUSE, dto);
      expect(expenseRepo.create).toHaveBeenCalledWith(expect.objectContaining({ id: ID, category: { id: 'c1' } }));
    });

    it('sending it again returns the stored expense without re-deciding the shopping flag', async () => {
      const stored = { id: ID, category: { id: 'c1', budget: { id: 'b1', house: { id: HOUSE } } } };
      const { service, expenseRepo, categoryRepo } = build({ expense: stored });
      expect(await service.addExpense('c1', HOUSE, dto)).toBe(stored);
      expect(expenseRepo.save).not.toHaveBeenCalled();
      expect(categoryRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('refuses an id that belongs to another house', async () => {
      const { service } = build({ expense: { id: ID, category: { budget: { house: { id: 'other' } } } } });
      await expect(service.addExpense('c1', HOUSE, dto)).rejects.toBeInstanceOf(ConflictException);
    });
  });
});
