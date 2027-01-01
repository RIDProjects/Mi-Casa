import 'reflect-metadata';
import { Repository } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TransactionsService } from './transactions.service';
import { Transaction } from '../database/entities/transaction.entity';
import { HouseCurrenciesService } from '../house-currencies/house-currencies.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';

/**
 * S4: date-only inputs of spending records are normalized to YYYY-MM-DD in
 * America/Havana before storing, both at the DTO boundary and in the service.
 */
describe('TransactionsService date normalization (America/Havana)', () => {
  let service: TransactionsService;
  let repo: jest.Mocked<Repository<Transaction>>;
  let houseCurrencies: jest.Mocked<HouseCurrenciesService>;

  const HOUSE_ID = 'house-1';
  const base = { tipo: 'gasto', concepto: 'Taxi', metodoPago: 'efectivo', monto: 30 };

  beforeEach(() => {
    repo = {
      create: jest.fn((data) => data),
      save: jest.fn(async (data) => ({ id: 'tx-1', createdAt: new Date(), ...data })),
      findOne: jest.fn(),
    } as unknown as jest.Mocked<Repository<Transaction>>;
    houseCurrencies = { resolveRateToLocal: jest.fn() } as unknown as jest.Mocked<HouseCurrenciesService>;
    service = new TransactionsService(repo, houseCurrencies);
  });

  it('stores the Havana date of an ISO timestamp on create (2026-02-01T02:00Z -> 2026-01-31)', async () => {
    const result = await service.create({ ...base, fecha: '2026-02-01T02:00:00Z' }, HOUSE_ID);

    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-01-31' }));
    expect(result.fecha).toBe('2026-01-31');
  });

  it('keeps a plain YYYY-MM-DD date unchanged', async () => {
    const result = await service.create({ ...base, fecha: '2026-02-01' }, HOUSE_ID);

    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-02-01' }));
    expect(result.fecha).toBe('2026-02-01');
  });

  it('normalizes and uses the normalized date for the rate lookup on create', async () => {
    houseCurrencies.resolveRateToLocal.mockResolvedValue({ localCode: 'CUP', rate: 380 });

    await service.create({ ...base, fecha: '2026-02-01T02:00:00Z', moneda: 'USD' }, HOUSE_ID);

    expect(houseCurrencies.resolveRateToLocal).toHaveBeenCalledWith(HOUSE_ID, 'USD', '2026-01-31');
  });

  it('normalizes an ISO timestamp on update', async () => {
    repo.findOne.mockResolvedValue({ id: 'tx-1', amount: 30, date: '2026-01-15' } as any);

    const result = await service.update('tx-1', HOUSE_ID, { ...base, fecha: '2026-02-01T02:00:00Z' });

    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-01-31' }));
    expect(result.fecha).toBe('2026-01-31');
  });
});

describe('CreateTransactionDto fecha normalization', () => {
  const base = { tipo: 'gasto', concepto: 'Taxi', monto: 10 };

  it('transforms an ISO timestamp to the Havana calendar date', async () => {
    const dto = plainToInstance(CreateTransactionDto, { ...base, fecha: '2026-02-01T02:00:00Z' });

    expect(dto.fecha).toBe('2026-01-31');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('leaves a plain YYYY-MM-DD date untouched', async () => {
    const dto = plainToInstance(CreateTransactionDto, { ...base, fecha: '2026-02-01' });

    expect(dto.fecha).toBe('2026-02-01');
    expect(await validate(dto)).toHaveLength(0);
  });
});
