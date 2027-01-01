import { BadRequestException, NotFoundException } from '@nestjs/common';
import { LoansService } from './loans.service';

function build(loan: any) {
  const repo: any = {
    findOne: jest.fn().mockResolvedValue(loan),
    save: jest.fn(async (x: any) => x),
  };
  return { service: new LoansService(repo), repo };
}

describe('LoansService.registerPayment (S13)', () => {
  it('lowers the loan balance by the monthly payment', async () => {
    const { service, repo } = build({ id: 'l1', house: { id: 'h1' }, currentDebt: 1000, initialDebt: 2000, monthlyPayment: 250 });
    const res = await service.registerPayment('l1', 'h1', 250);
    expect(res.amount).toBe(250);
    expect(res.loan.deudaActual).toBe(750);
    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ currentDebt: 750 }));
  });

  it('caps the payment at the balance still owed and never goes negative', async () => {
    const { service } = build({ id: 'l1', house: { id: 'h1' }, currentDebt: 100, initialDebt: 1000, monthlyPayment: 250 });
    const res = await service.registerPayment('l1', 'h1', 250);
    expect(res.amount).toBe(100);
    expect(res.loan.deudaActual).toBe(0);
  });

  it('rejects a paid-off loan, a non-positive amount and a loan of another house', async () => {
    const paid = build({ id: 'l1', house: { id: 'h1' }, currentDebt: 0, initialDebt: 1000, monthlyPayment: 250 });
    await expect(paid.service.registerPayment('l1', 'h1', 250)).rejects.toBeInstanceOf(BadRequestException);

    const ok = build({ id: 'l1', house: { id: 'h1' }, currentDebt: 500, initialDebt: 1000, monthlyPayment: 250 });
    await expect(ok.service.registerPayment('l1', 'h1', 0)).rejects.toBeInstanceOf(BadRequestException);

    const missing = build(null);
    await expect(missing.service.registerPayment('l1', 'h1', 250)).rejects.toBeInstanceOf(NotFoundException);
  });
});
