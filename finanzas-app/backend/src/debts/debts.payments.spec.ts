import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DebtsService } from './debts.service';
import { Debt } from '../database/entities/debt.entity';
import { DebtPayment } from '../database/entities/debt-payment.entity';

/** Abonos (partial payments): `Debt.amount` stays the balance still owed, so shared totals do not change. */
describe('DebtsService abonos', () => {
  const HOUSE = 'house-1';

  function build(opts: { debt?: any | null; payment?: any | null; debts?: any[]; payments?: any[] } = {}) {
    const debt = opts.debt === undefined
      ? { id: 'd1', personName: 'Ana', amount: 1000, isPaid: false, paidAt: null, type: 'i_owe', house: { id: HOUSE } }
      : opts.debt;
    const manager: any = {
      findOne: jest.fn(async (entity: any) => (entity === Debt ? debt : opts.payment ?? null)),
      create: jest.fn((_e: any, d: any) => ({ id: 'p-new', ...d })),
      save: jest.fn(async (_e: any, o: any) => o),
      remove: jest.fn(async (_e: any, o: any) => o),
    };
    const debtRepo: any = {
      manager: { transaction: jest.fn(async (cb: any) => cb(manager)) },
      find: jest.fn().mockResolvedValue(opts.debts ?? []),
      findOne: jest.fn().mockResolvedValue(debt),
    };
    const paymentRepo: any = { find: jest.fn().mockResolvedValue(opts.payments ?? []) };
    return { service: new DebtsService(debtRepo, paymentRepo), debt, manager, debtRepo, paymentRepo };
  }

  it('lowers the balance and records the abono', async () => {
    const { service, debt, manager } = build();
    const res: any = await service.addPayment('d1', HOUSE, { amount: 300, note: 'Primer abono' });
    expect(debt.amount).toBe(700);
    expect(debt.isPaid).toBe(false);
    expect(manager.create).toHaveBeenCalledWith(DebtPayment, expect.objectContaining({ amount: 300, note: 'Primer abono', debt }));
    expect(res.debt.amount).toBe(700);
    expect(res.payment.amount).toBe(300);
  });

  it('marks the debt as paid when the abono covers what is left', async () => {
    const { service, debt } = build();
    await service.addPayment('d1', HOUSE, { amount: 1000 });
    expect(debt.amount).toBe(0);
    expect(debt.isPaid).toBe(true);
    expect(debt.paidAt).toBeInstanceOf(Date);
  });

  it('rejects an abono that is zero, negative or bigger than the balance, saving nothing', async () => {
    const { service, manager } = build();
    for (const amount of [0, -5, 1000.01]) {
      await expect(service.addPayment('d1', HOUSE, { amount })).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('rejects an abono on a debt that is already paid', async () => {
    const { service, manager } = build({ debt: { id: 'd1', amount: 0, isPaid: true, house: { id: HOUSE } } });
    await expect(service.addPayment('d1', HOUSE, { amount: 10 })).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('does not find a debt of another house', async () => {
    const { service, manager } = build({ debt: null });
    await expect(service.addPayment('d1', 'other-house', { amount: 10 })).rejects.toBeInstanceOf(NotFoundException);
    expect(manager.findOne).toHaveBeenCalledWith(Debt, { where: { id: 'd1', house: { id: 'other-house' } } });
  });

  it('undoing an abono gives the amount back and reopens a debt it had paid off', async () => {
    const paid = { id: 'd1', amount: 0, isPaid: true, paidAt: new Date(), house: { id: HOUSE } };
    const { service, manager } = build({ debt: paid, payment: { id: 'p1', amount: 400, debt: paid } });
    await service.removePayment('d1', 'p1', HOUSE);
    expect(paid.amount).toBe(400);
    expect(paid.isPaid).toBe(false);
    expect(paid.paidAt).toBeNull();
    expect(manager.remove).toHaveBeenCalled();
  });

  it('undoing an abono that does not belong to the debt is a 404', async () => {
    const { service } = build({ payment: null });
    await expect(service.removePayment('d1', 'nope', HOUSE)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lists the debts with what was paid and the percentage paid of the original total', async () => {
    const { service } = build({
      debts: [
        { id: 'd1', amount: 700, isPaid: false },
        { id: 'd2', amount: 500, isPaid: false },
        { id: 'd3', amount: 0, isPaid: true },
      ],
      payments: [{ amount: '300.00', debt: { id: 'd1' } }],
    });
    const list: any[] = await service.findAll(HOUSE);
    expect(list.find((d) => d.id === 'd1')).toMatchObject({ amount: 700, paidAmount: 300, progress: 30 });
    expect(list.find((d) => d.id === 'd2')).toMatchObject({ paidAmount: 0, progress: 0 });
    expect(list.find((d) => d.id === 'd3')).toMatchObject({ progress: 100 });
  });

  it('keeps findAll working for a house without debts', async () => {
    const { service, paymentRepo } = build({ debts: [] });
    expect(await service.findAll(HOUSE)).toEqual([]);
    expect(paymentRepo.find).not.toHaveBeenCalled();
  });

  describe('sumPaidForMonth', () => {
    afterEach(() => jest.useRealTimers());

    it('sums only the abonos created in the requested app-timezone month', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-11-15T15:00:00Z'));
      const { service, paymentRepo } = build({
        payments: [
          // 2026-12-01T02:00Z is still Nov 30 21:00 in Havana (America/Havana).
          { amount: '120.50', createdAt: new Date('2026-12-01T02:00:00Z') },
          { amount: 79.5, createdAt: new Date('2026-11-02T15:00:00Z') },
          { amount: 400, createdAt: new Date('2026-11-01T02:00:00Z') }, // Oct 31 21:00 Havana
          { amount: 50, createdAt: new Date('2026-10-15T15:00:00Z') },
        ],
      });

      const nov = await service.sumPaidForMonth(HOUSE, '2026-11');
      expect(nov).toBe(200);
      expect(paymentRepo.find).toHaveBeenCalledWith({
        where: { debt: { house: { id: HOUSE } } },
        relations: ['debt', 'debt.house'],
      });
    });

    it('returns 0 without a payment repository or house', async () => {
      const debtRepo: any = { find: jest.fn() };
      const service = new DebtsService(debtRepo);
      expect(await service.sumPaidForMonth(HOUSE, '2026-11')).toBe(0);
      const { service: withRepo } = build({ payments: [{ amount: 10, createdAt: new Date() }] });
      expect(await withRepo.sumPaidForMonth('', '2026-11')).toBe(0);
    });
  });
});
