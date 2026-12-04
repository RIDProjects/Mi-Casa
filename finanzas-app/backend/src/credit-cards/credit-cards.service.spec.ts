import { CreditCardsService } from './credit-cards.service';

describe('CreditCardsService minimum payment', () => {
  const HOUSE = 'house-1';

  function build(existing?: any) {
    const repo: any = {
      create: jest.fn((d) => ({ id: 'c1', cardType: 'credit', paymentType: 'full', annualRate: 0, currentBalance: 0, creditLimit: 0, ...d })),
      save: jest.fn(async (c) => c),
      findOne: jest.fn().mockResolvedValue(existing ?? null),
    };
    return { service: new CreditCardsService(repo), repo };
  }

  it('stores the minimum payment on create and returns it as pagoMinimo', async () => {
    const { service, repo } = build();
    const res: any = await service.create({ banco: 'B', nombreTarjeta: 'Metro', pagoMinimo: 3890 }, HOUSE);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ minimumPayment: 3890 }));
    expect(res.pagoMinimo).toBe(3890);
  });

  it('returns null when the card has no minimum payment, and a number when the column comes as a decimal string', async () => {
    const { service } = build();
    const none: any = await service.create({ banco: 'B', nombreTarjeta: 'Metro' }, HOUSE);
    expect(none.pagoMinimo).toBeNull();
    const { service: s2 } = build({ id: 'c2', house: { id: HOUSE }, minimumPayment: '3890.00', paymentType: 'full' });
    const updated: any = await s2.update('c2', HOUSE, { nombreTarjeta: 'Metro' });
    expect(updated.pagoMinimo).toBe(3890);
  });

  it('updates the minimum payment and clears it with null', async () => {
    const card: any = { id: 'c1', house: { id: HOUSE }, minimumPayment: 3890, paymentType: 'full' };
    const { service } = build(card);
    const changed: any = await service.update('c1', HOUSE, { pagoMinimo: 4200 });
    expect(changed.pagoMinimo).toBe(4200);
    const cleared: any = await service.update('c1', HOUSE, { pagoMinimo: null as any });
    expect(cleared.pagoMinimo).toBeNull();
  });

  it('leaves the minimum payment alone when an update does not mention it', async () => {
    const card: any = { id: 'c1', house: { id: HOUSE }, minimumPayment: 3890, paymentType: 'full' };
    const { service } = build(card);
    const res: any = await service.update('c1', HOUSE, { saldoActual: 500 });
    expect(res.pagoMinimo).toBe(3890);
  });
});
