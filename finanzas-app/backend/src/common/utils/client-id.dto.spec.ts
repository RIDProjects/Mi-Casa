import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateTransactionDto } from '../../transactions/dto/create-transaction.dto';
import { CreateHouseholdExpenseDto } from '../../household-expenses/dto/create-household-expense.dto';
import { CreatePurchaseItemDto } from '../../purchases/dto/create-purchase-item.dto';
import { UpdatePurchaseItemDto } from '../../purchases/dto/update-purchase-item.dto';
import { UpdateHouseholdExpenseDto } from '../../household-expenses/dto/update-household-expense.dto';

const GOOD = '0b0b6e0e-5a63-4f3a-9f55-3d2f2d6a1c11';
const errorsFor = async (cls: any, body: object) => (await validate(plainToInstance(cls, body) as object, { whitelist: true })).map((e) => e.property);

describe('client id in the create DTOs', () => {
  it('accepts a UUID and an absent id', async () => {
    expect(await errorsFor(CreatePurchaseItemDto, { name: 'Arroz', id: GOOD })).not.toContain('id');
    expect(await errorsFor(CreatePurchaseItemDto, { name: 'Arroz' })).not.toContain('id');
    expect(await errorsFor(CreateHouseholdExpenseDto, { fecha: '2026-12-04', descripcion: 'x', monto: 1, moneda: 'CUP', mes: '2026-12', id: GOOD })).not.toContain('id');
    expect(await errorsFor(CreateTransactionDto, { tipo: 'gasto', concepto: 'x', fecha: '2026-12-04', monto: 1, metodoPago: 'efectivo', id: GOOD })).not.toContain('id');
  });

  it('rejects an id that is not a UUID', async () => {
    expect(await errorsFor(CreatePurchaseItemDto, { name: 'Arroz', id: 'not-a-uuid' })).toContain('id');
    expect(await errorsFor(CreateHouseholdExpenseDto, { fecha: '2026-12-04', descripcion: 'x', monto: 1, moneda: 'CUP', mes: '2026-12', id: '123' })).toContain('id');
    expect(await errorsFor(CreateTransactionDto, { tipo: 'gasto', concepto: 'x', fecha: '2026-12-04', monto: 1, metodoPago: 'efectivo', id: 5 })).toContain('id');
  });

  it('the edit DTOs do not accept an id: it would be copied onto the stored row', async () => {
    const validated = async (cls: any, body: object) => {
      const inst = plainToInstance(cls, body) as object;
      const errs = await validate(inst, { whitelist: true, forbidUnknownValues: false });
      return { errs: errs.map((e) => e.property), id: (inst as any).id };
    };
    // whitelist strips unknown properties in the real pipe; here we check the DTO class has no id rule
    const purchase = await validated(UpdatePurchaseItemDto, { name: 'x', id: GOOD });
    expect(purchase.id).toBeUndefined();
    const outing = await validated(UpdateHouseholdExpenseDto, { descripcion: 'x', id: GOOD });
    expect(outing.id).toBeUndefined();
  });
});
