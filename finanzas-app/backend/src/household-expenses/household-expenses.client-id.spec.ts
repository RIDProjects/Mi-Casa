import { ConflictException } from '@nestjs/common';
import { HouseholdExpensesService } from './household-expenses.service';

/** The phone generates the real id of a new outing, so a retried send never duplicates it. */
describe('HouseholdExpensesService client ids', () => {
  const HOUSE = 'house-1';
  const MONTH = '2026-12';
  const ID = '7d1f3c52-9e1b-4a6e-8a0f-2f1d6c3b9a22';
  const dto = { fecha: '2026-12-04', descripcion: 'Cena', monto: 10, moneda: 'CUP', mes: MONTH };

  function build(found: any = null) {
    const repo: any = {
      create: jest.fn((d) => d),
      save: jest.fn(async (d) => ({ createdAt: new Date(), ...d })),
      find: jest.fn(async () => []),
      findOne: jest.fn().mockResolvedValue(found),
    };
    const listRepo: any = { findOne: jest.fn().mockResolvedValue(null) };
    const currencies: any = {
      resolveRateToLocal: jest.fn().mockResolvedValue({ localCode: 'CUP', rate: 1 }),
      findByHouse: jest.fn().mockResolvedValue([{ currencyCode: 'CUP', isLocal: true, symbol: '$' }]),
      getRates: jest.fn().mockResolvedValue({ CUP: 1 }),
    };
    const budget: any = { getOutingsBudget: jest.fn().mockResolvedValue(null) };
    return { service: new HouseholdExpensesService(repo, listRepo, currencies, budget), repo };
  }

  it('stores a new outing under the id the client sent', async () => {
    const { service, repo } = build();
    const res: any = await service.create({ ...dto, id: ID }, HOUSE);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ id: ID }));
    expect(res.expense?.id ?? res.id).toBe(ID);
  });

  it('without an id it behaves as before', async () => {
    const { service, repo } = build();
    await service.create(dto, HOUSE);
    expect(repo.findOne).not.toHaveBeenCalled();
    expect(repo.create).toHaveBeenCalledWith(expect.not.objectContaining({ id: expect.anything() }));
  });

  it('a retry of an id already stored in this house returns it and saves nothing', async () => {
    const stored = { id: ID, date: '2026-12-04', description: 'Cena', category: 'Salidas', amount: 10, currencyCode: 'CUP', exchangeRate: 1, amountLocal: 10, place: null, notes: null, month: MONTH, house: { id: HOUSE }, createdAt: new Date() };
    const { service, repo } = build(stored);
    const res: any = await service.create({ ...dto, id: ID }, HOUSE);
    expect(res.expense?.id ?? res.id).toBe(ID);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('refuses an id that belongs to another house', async () => {
    const { service, repo } = build({ id: ID, house: { id: 'other-house' } });
    await expect(service.create({ ...dto, id: ID }, HOUSE)).rejects.toBeInstanceOf(ConflictException);
    expect(repo.save).not.toHaveBeenCalled();
  });
});
