import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CreditCardsService } from './credit-cards.service';

function build(card: any) {
  const repo: any = {
    findOne: jest.fn().mockResolvedValue(card),
    save: jest.fn(async (x: any) => x),
  };
  return { service: new CreditCardsService(repo), repo };
}

describe('CreditCardsService.registerPayment (S13)', () => {
  it('lowers the card balance by the minimum payment', async () => {
    const { service, repo } = build({ id: 'k1', house: { id: 'h1' }, currentBalance: 1000, creditLimit: 2000 });
    const res = await service.registerPayment('k1', 'h1', 50);
    expect(res.amount).toBe(50);
    expect(res.card.saldoActual).toBe(950);
    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ currentBalance: 950 }));
  });

  it('caps the payment at the balance and never goes negative', async () => {
    const { service } = build({ id: 'k1', house: { id: 'h1' }, currentBalance: 30, creditLimit: 2000 });
    const res = await service.registerPayment('k1', 'h1', 50);
    expect(res.amount).toBe(30);
    expect(res.card.saldoActual).toBe(0);
  });

  it('rejects a card with no balance, a non-positive amount and an unknown card', async () => {
    const empty = build({ id: 'k1', house: { id: 'h1' }, currentBalance: 0, creditLimit: 2000 });
    await expect(empty.service.registerPayment('k1', 'h1', 50)).rejects.toBeInstanceOf(BadRequestException);

    const ok = build({ id: 'k1', house: { id: 'h1' }, currentBalance: 500, creditLimit: 2000 });
    await expect(ok.service.registerPayment('k1', 'h1', 0)).rejects.toBeInstanceOf(BadRequestException);

    const missing = build(null);
    await expect(missing.service.registerPayment('k1', 'h1', 50)).rejects.toBeInstanceOf(NotFoundException);
  });
});
