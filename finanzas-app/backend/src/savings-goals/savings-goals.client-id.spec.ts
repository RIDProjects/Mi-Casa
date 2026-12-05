import { ConflictException } from '@nestjs/common';
import { SavingsGoalsService } from './savings-goals.service';

describe('SavingsGoalsService client ids', () => {
  const HOUSE = 'house-1';
  const ID = '0b0b6e0e-5a63-4f3a-9f55-3d2f2d6a1c11';
  const build = (stored: any = null) => {
    const repo: any = {
      create: jest.fn((d: any) => d),
      save: jest.fn(async (d: any) => ({ goalAmount: 0, currentSavings: 0, months: 1, annualInterestRate: 0, ...d })),
      findOne: jest.fn().mockResolvedValue(stored),
    };
    return { service: new SavingsGoalsService(repo), repo };
  };

  it('stores the goal under the id the app generated', async () => {
    const { service, repo } = build();
    await service.create({ id: ID, nombre: 'Viaje', montoMeta: 100 } as any, HOUSE);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ id: ID, house: { id: HOUSE } }));
  });

  it('sending it again returns the stored goal and saves nothing', async () => {
    const { service, repo } = build({ id: ID, name: 'Viaje', goalAmount: 100, currentSavings: 0, months: 1, annualInterestRate: 0, house: { id: HOUSE } });
    const res: any = await service.create({ id: ID, nombre: 'Viaje', montoMeta: 100 } as any, HOUSE);
    expect(res.id).toBe(ID);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('refuses an id that belongs to another house', async () => {
    const { service, repo } = build({ id: ID, house: { id: 'other' } });
    await expect(service.create({ id: ID, nombre: 'Viaje' } as any, HOUSE)).rejects.toBeInstanceOf(ConflictException);
    expect(repo.save).not.toHaveBeenCalled();
  });
});
