import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCreditCardDto } from './create-credit-card.dto';

const errorsFor = async (body: object) =>
  (await validate(plainToInstance(CreateCreditCardDto, { banco: 'B', nombreTarjeta: 'N', ...body }))).map((e) => e.property);

describe('CreateCreditCardDto pagoMinimo', () => {
  it.each([[3890], [0], [undefined], [null]])('accepts %p', async (pagoMinimo) => {
    expect(await errorsFor({ pagoMinimo })).toEqual([]);
  });

  it('rejects a negative or non-numeric minimum payment', async () => {
    expect(await errorsFor({ pagoMinimo: -1 })).toContain('pagoMinimo');
    expect(await errorsFor({ pagoMinimo: 'abc' })).toContain('pagoMinimo');
  });
});
