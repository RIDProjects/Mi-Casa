import 'reflect-metadata';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DebtsService } from './debts.service';
import { CreateDebtDto } from './dto/create-debt.dto';
import { Debt } from '../database/entities/debt.entity';
import { DebtPayment } from '../database/entities/debt-payment.entity';

describe('CreateDebtDto fixed monthly abono (S13)', () => {
  const base = { personName: 'Ana', amount: '500', type: 'i_owe' };
  const errorsFor = async (body: object) =>
    validate(plainToInstance(CreateDebtDto, body), { whitelist: true, forbidNonWhitelisted: true });

  it('keeps monthlyPayment and paymentDay optional (older clients do not send them)', async () => {
    expect(await errorsFor(base)).toHaveLength(0);
  });

  it('accepts a fixed abono with its due day, and null to clear it', async () => {
    expect(await errorsFor({ ...base, monthlyPayment: 250, paymentDay: 15 })).toHaveLength(0);
    expect((await errorsFor({ ...base, monthlyPayment: null, paymentDay: null })).map((e) => e.property)).toEqual([]);
  });

  it('rejects a due day outside 1-31', async () => {
    expect((await errorsFor({ ...base, paymentDay: 0 })).map((e) => e.property)).toContain('paymentDay');
    expect((await errorsFor({ ...base, paymentDay: 32 })).map((e) => e.property)).toContain('paymentDay');
  });
});

describe('DebtsService.registerFixedPayment (S13)', () => {
  function build(debt: any, priorPayment: any = null) {
    const manager: any = {
      findOne: jest.fn(async (entity: any) => (entity === DebtPayment ? null : debt)),
      create: jest.fn((_entity: any, row: any) => row),
      save: jest.fn(async (entity: any, row: any) => {
        if (entity === DebtPayment) return { id: 'p-new', ...row };
        return row;
      }),
    };
    const debtRepo: any = {
      findOne: jest.fn().mockResolvedValue(debt),
      manager: { transaction: jest.fn(async (cb: any) => cb(manager)) },
    };
    const paymentRepo: any = { findOne: jest.fn().mockResolvedValue(priorPayment) };
    const service = new DebtsService(debtRepo, paymentRepo);
    return { service, debtRepo, paymentRepo, manager };
  }

  it('registers the abono through addPayment and lowers the balance once', async () => {
    const debt: any = { id: 'd1', amount: 500, isPaid: false, house: { id: 'h1' } };
    const { service, manager } = build(debt);

    const result = await service.registerFixedPayment('d1', 'h1', { id: 'conf-1', amount: 100, note: 'Abono fijo' });

    expect(result.payment).toMatchObject({ id: 'conf-1', amount: 100, note: 'Abono fijo' });
    expect(Number(result.debt.amount)).toBe(400);
    expect(manager.save).toHaveBeenCalledWith(Debt, expect.objectContaining({ amount: 400 }));
  });

  it('never pays more than what is still owed', async () => {
    const debt: any = { id: 'd1', amount: 40, isPaid: false, house: { id: 'h1' } };
    const { service } = build(debt);

    const result = await service.registerFixedPayment('d1', 'h1', { id: 'conf-1', amount: 100 });

    expect(Number(result.payment.amount)).toBe(40);
    expect(Number(result.debt.amount)).toBe(0);
    expect(result.debt.isPaid).toBe(true);
  });

  it('returns the abono already stored for the confirmation id without paying twice', async () => {
    const debt: any = { id: 'd1', amount: 400, isPaid: false, house: { id: 'h1' } };
    const prior = { id: 'conf-1', amount: 100, debt: { id: 'd1', house: { id: 'h1' } } };
    const { service, debtRepo } = build(debt, prior);

    const result = await service.registerFixedPayment('d1', 'h1', { id: 'conf-1', amount: 100 });

    expect(debtRepo.manager.transaction).not.toHaveBeenCalled();
    expect(result.payment).toBe(prior);
    expect(Number(result.debt.amount)).toBe(400);
  });

  it('refuses a confirmation id already used on another debt', async () => {
    const debt: any = { id: 'd1', amount: 400, isPaid: false, house: { id: 'h1' } };
    const prior = { id: 'conf-1', amount: 100, debt: { id: 'other', house: { id: 'h1' } } };
    const { service } = build(debt, prior);

    await expect(service.registerFixedPayment('d1', 'h1', { id: 'conf-1', amount: 100 }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses a debt with no balance left', async () => {
    const debt: any = { id: 'd1', amount: 0, isPaid: false, house: { id: 'h1' } };
    const { service } = build(debt);
    await expect(service.registerFixedPayment('d1', 'h1', { amount: 100 })).rejects.toBeInstanceOf(BadRequestException);
  });
});
