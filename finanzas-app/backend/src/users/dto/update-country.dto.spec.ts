import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateUserDto } from './create-user.dto';
import { UpdateProfileDto } from '../../auth/dto/update-profile.dto';

const countryErrors = async (Cls: any, country: unknown) =>
  (await validate(plainToInstance(Cls, { country }))).filter((e) => e.property === 'country');

describe.each([UpdateUserDto, UpdateProfileDto])('%p country', (Cls) => {
  it.each(['CU', 'US', 'ES', 'cu'])('accepts %s', async (c) => {
    expect(await countryErrors(Cls, c)).toHaveLength(0);
  });
  it('is optional', async () => {
    expect(await countryErrors(Cls, undefined)).toHaveLength(0);
  });
  it.each(['USA', 'U', '1A', '', 5])('rejects %p', async (c) => {
    expect(await countryErrors(Cls, c)).not.toHaveLength(0);
  });
});
