import { ConflictException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { TransactionsService } from './transactions.service';
import { Transaction } from '../database/entities/transaction.entity';
import { HouseCurrenciesService } from '../house-currencies/house-currencies.service';

/** The phone generates the real id of a new movement, so a retried send never duplicates it. */
describe('TransactionsService client ids', () => {
  const HOUSE = 'house-1';
  const ID = '0b0b6e0e-5a63-4f3a-9f55-3d2f2d6a1c11';
  const base = { tipo: 'gasto', concepto: 'Taxi', categoria: 'Transporte', fecha: '2026-12-04', metodoPago: 'efectivo', monto: 400 };
  let service: TransactionsService;
  let repo: jest.Mocked<Repository<Transaction>>;

  beforeEach(() => {
    repo = {
      create: jest.fn((d) => d),
      save: jest.fn(async (d) => ({ createdAt: new Date(), ...d })),
      findOne: jest.fn().mockResolvedValue(null),
    } as unknown as jest.Mocked<Repository<Transaction>>;
    service = new TransactionsService(repo, {} as unknown as HouseCurrenciesService);
  });

  it('stores a new movement under the id the client sent', async () => {
    const res = await service.create({ ...base, id: ID }, HOUSE);
    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ id: ID }));
    expect(res.id).toBe(ID);
  });

  it('without an id it behaves as before (the database generates it)', async () => {
    await service.create(base, HOUSE);
    expect(repo.findOne).not.toHaveBeenCalled();
    expect(repo.save).toHaveBeenCalledWith(expect.not.objectContaining({ id: expect.anything() }));
  });

  it('a retry of an id already stored in this house returns that movement and saves nothing', async () => {
    repo.findOne.mockResolvedValue({ id: ID, type: 'gasto', concept: 'Taxi', category: 'Transporte', amount: 400, date: '2026-12-04', paymentMethod: 'efectivo', house: { id: HOUSE }, createdAt: new Date() } as any);
    const res = await service.create({ ...base, id: ID }, HOUSE);
    expect(res.id).toBe(ID);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('refuses an id that belongs to another house', async () => {
    repo.findOne.mockResolvedValue({ id: ID, house: { id: 'other-house' } } as any);
    await expect(service.create({ ...base, id: ID }, HOUSE)).rejects.toBeInstanceOf(ConflictException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('two requests racing with the same id end with one row and the same answer', async () => {
    const dup = Object.assign(new Error('duplicate key'), { code: '23505' });
    repo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: ID, type: 'gasto', concept: 'Taxi', amount: 400, house: { id: HOUSE }, createdAt: new Date() } as any);
    repo.save.mockRejectedValueOnce(dup);
    const res = await service.create({ ...base, id: ID }, HOUSE);
    expect(res.id).toBe(ID);
  });

  it('the food rule still applies to a first send', async () => {
    await expect(service.create({ ...base, categoria: 'Comida', id: ID }, HOUSE)).rejects.toThrow(/Compra/);
    expect(repo.save).not.toHaveBeenCalled();
  });
});
