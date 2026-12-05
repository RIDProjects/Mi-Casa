import { ConflictException } from '@nestjs/common';
import { DebtsService } from './debts.service';
import { Debt } from '../database/entities/debt.entity';
import { DebtPayment } from '../database/entities/debt-payment.entity';

/** The mobile app may send the same create twice (offline queue, lost answer): it must leave one row. */
describe('DebtsService client ids', () => {
  const HOUSE = 'house-1';
  const ID = '0b0b6e0e-5a63-4f3a-9f55-3d2f2d6a1c11';
  const PAY_ID = '7c1f6e0e-5a63-4f3a-9f55-3d2f2d6a1c22';

  describe('create', () => {
    const build = (stored: any = null) => {
      const debtRepo: any = {
        create: jest.fn((d: any) => d),
        save: jest.fn(async (d: any) => d),
        findOne: jest.fn().mockResolvedValue(stored),
      };
      return { service: new DebtsService(debtRepo), debtRepo };
    };

    it('stores the debt under the id the app generated', async () => {
      const { service, debtRepo } = build();
      const saved: any = await service.create({ id: ID, personName: 'Ana', amount: 100, type: 'i_owe' } as any, HOUSE);
      expect(debtRepo.create).toHaveBeenCalledWith(expect.objectContaining({ id: ID, house: { id: HOUSE } }));
      expect(saved.id).toBe(ID);
    });

    it('sending it again returns the stored debt and saves nothing', async () => {
      const stored = { id: ID, personName: 'Ana', house: { id: HOUSE } };
      const { service, debtRepo } = build(stored);
      expect(await service.create({ id: ID, personName: 'Ana', amount: 100, type: 'i_owe' } as any, HOUSE)).toBe(stored);
      expect(debtRepo.save).not.toHaveBeenCalled();
    });

    it('refuses an id that belongs to another house', async () => {
      const { service, debtRepo } = build({ id: ID, house: { id: 'other' } });
      await expect(service.create({ id: ID, personName: 'Ana', amount: 1, type: 'i_owe' } as any, HOUSE)).rejects.toBeInstanceOf(ConflictException);
      expect(debtRepo.save).not.toHaveBeenCalled();
    });

    it('without an id it behaves as before (no lookup)', async () => {
      const { service, debtRepo } = build();
      await service.create({ personName: 'Ana', amount: 1, type: 'i_owe' } as any, HOUSE);
      expect(debtRepo.findOne).not.toHaveBeenCalled();
      expect(debtRepo.save).toHaveBeenCalled();
    });
  });

  describe('addPayment', () => {
    const build = (prior: any = null, debtOver: any = {}) => {
      const debt = { id: 'd1', amount: 1000, isPaid: false, house: { id: HOUSE }, ...debtOver };
      const manager: any = {
        findOne: jest.fn(async (entity: any) => (entity === Debt ? debt : prior)),
        create: jest.fn((_e: any, d: any) => ({ ...d })),
        save: jest.fn(async (_e: any, o: any) => o),
      };
      const debtRepo: any = { manager: { transaction: jest.fn(async (cb: any) => cb(manager)) } };
      return { service: new DebtsService(debtRepo, {} as any), debt, manager };
    };

    it('stores the abono under the id the app generated', async () => {
      const { service, manager, debt } = build();
      await service.addPayment('d1', HOUSE, { id: PAY_ID, amount: 300 } as any);
      expect(manager.create).toHaveBeenCalledWith(DebtPayment, expect.objectContaining({ id: PAY_ID, amount: 300 }));
      expect(debt.amount).toBe(700);
    });

    it('sending the same abono again does not lower the balance twice', async () => {
      const prior = { id: PAY_ID, amount: 300, debt: { id: 'd1', house: { id: HOUSE } } };
      const { service, manager, debt } = build(prior, { amount: 700 });
      const res: any = await service.addPayment('d1', HOUSE, { id: PAY_ID, amount: 300 } as any);
      expect(res.payment).toBe(prior);
      expect(res.debt.amount).toBe(700);
      expect(manager.save).not.toHaveBeenCalled();
      expect(debt.amount).toBe(700);
    });

    it('a resend still works after that abono paid the debt off', async () => {
      const prior = { id: PAY_ID, amount: 1000, debt: { id: 'd1', house: { id: HOUSE } } };
      const { service, manager } = build(prior, { amount: 0, isPaid: true });
      const res: any = await service.addPayment('d1', HOUSE, { id: PAY_ID, amount: 1000 } as any);
      expect(res.payment).toBe(prior);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('refuses an abono id that belongs to another debt or house', async () => {
      const { service, manager } = build({ id: PAY_ID, amount: 5, debt: { id: 'other-debt', house: { id: HOUSE } } });
      await expect(service.addPayment('d1', HOUSE, { id: PAY_ID, amount: 5 } as any)).rejects.toBeInstanceOf(ConflictException);
      expect(manager.save).not.toHaveBeenCalled();
    });
  });
});
