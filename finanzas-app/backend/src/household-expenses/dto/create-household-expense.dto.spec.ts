import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateHouseholdExpenseDto } from './create-household-expense.dto';

const base = { fecha: '2026-11-05', descripcion: 'Cena', monto: 100, moneda: 'CUP', mes: '2026-11' };
const errorsFor = async (extra: object) =>
  (await validate(plainToInstance(CreateHouseholdExpenseDto, { ...base, ...extra }))).map(e => e.property);

describe('CreateHouseholdExpenseDto categoria', () => {
  it('accepts Salidas', async () => {
    expect(await errorsFor({ categoria: 'Salidas' })).toEqual([]);
  });

  it('accepts no category at all (defaults to Salidas on save)', async () => {
    expect(await errorsFor({})).toEqual([]);
  });

  it.each(['Comida', 'Transporte', 'Hogar', 'Salud', 'Ocio', 'Shopper', 'Otros'])(
    'rejects the removed category %s',
    async (categoria) => {
      expect(await errorsFor({ categoria })).toContain('categoria');
    },
  );
});

describe('CreateHouseholdExpenseDto fecha normalization (America/Havana)', () => {
  it('normalizes an ISO timestamp to the Havana calendar date', async () => {
    const dto = plainToInstance(CreateHouseholdExpenseDto, {
      ...base,
      fecha: '2026-02-01T02:00:00Z',
      mes: '2026-02',
    });

    expect(dto.fecha).toBe('2026-01-31');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('keeps a plain YYYY-MM-DD date unchanged', async () => {
    const dto = plainToInstance(CreateHouseholdExpenseDto, base);

    expect(dto.fecha).toBe('2026-11-05');
    expect(await validate(dto)).toHaveLength(0);
  });
});
