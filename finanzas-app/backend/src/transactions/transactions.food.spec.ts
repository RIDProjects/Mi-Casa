import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { TransactionsService } from './transactions.service';
import { Transaction } from '../database/entities/transaction.entity';
import { HouseCurrenciesService } from '../house-currencies/house-currencies.service';

/**
 * Food is registered only through Compra (the market purchase flow), so the same spend is
 * never recorded twice. Existing "Comida" movements stay editable.
 */
describe('TransactionsService food restriction', () => {
  const HOUSE = 'house-1';
  const base = { tipo: 'gasto', concepto: 'Mercado', fecha: '2026-12-01', metodoPago: 'efectivo', monto: 100 };
  let service: TransactionsService;
  let repo: jest.Mocked<Repository<Transaction>>;

  beforeEach(() => {
    repo = {
      create: jest.fn((d) => d),
      save: jest.fn(async (d) => ({ id: 'tx-1', createdAt: new Date(), ...d })),
      findOne: jest.fn(),
    } as unknown as jest.Mocked<Repository<Transaction>>;
    service = new TransactionsService(repo, {} as unknown as HouseCurrenciesService);
  });

  it.each(['Comida', 'comida', '  COMIDA '])('rejects a new expense in the category %p', async (categoria) => {
    await expect(service.create({ ...base, categoria }, HOUSE)).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('explains where to register food', async () => {
    await expect(service.create({ ...base, categoria: 'Comida' }, HOUSE)).rejects.toThrow(/Compra/);
  });

  it('still accepts other expense categories and income', async () => {
    await service.create({ ...base, categoria: 'Transporte' }, HOUSE);
    await service.create({ ...base, tipo: 'ingreso_fijo', categoria: 'Comida' }, HOUSE);
    expect(repo.save).toHaveBeenCalledTimes(2);
  });

  it('rejects changing an existing expense to Comida', async () => {
    repo.findOne.mockResolvedValue({ id: 'tx-1', type: 'gasto', category: 'Transporte' } as any);
    await expect(service.update('tx-1', HOUSE, { ...base, categoria: 'Comida' })).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('lets an existing Comida movement keep being edited (legacy data)', async () => {
    repo.findOne.mockResolvedValue({ id: 'tx-1', type: 'gasto', category: 'Comida' } as any);
    await service.update('tx-1', HOUSE, { ...base, categoria: 'Comida', monto: 250 });
    expect(repo.save).toHaveBeenCalled();
  });
});
