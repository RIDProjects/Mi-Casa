import { ConflictException } from '@nestjs/common';
import { CuotasService } from './cuotas.service';

describe('CuotasService client ids', () => {
  const HOUSE = 'house-1';
  const ID = '0b0b6e0e-5a63-4f3a-9f55-3d2f2d6a1c11';
  const dto: any = { id: ID, description: 'Laptop', totalAmount: 1200, numberOfInstallments: 12, monthlyAmount: 100 };
  const build = (stored: any = null) => {
    const repo: any = {
      create: jest.fn((d: any) => d),
      save: jest.fn(async (d: any) => ({ ...d })),
      findOne: jest.fn().mockResolvedValue(stored),
    };
    return { service: new CuotasService(repo), repo };
  };

  it('stores the record under the id the app generated', async () => {
    const { service, repo } = build();
    await service.create(dto, HOUSE);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ id: ID, house: { id: HOUSE } }));
  });

  it('sending it again returns the stored record and saves nothing', async () => {
    const { service, repo } = build({ id: ID, house: { id: HOUSE } });
    const res: any = await service.create(dto, HOUSE);
    expect(res.id).toBe(ID);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('refuses an id that belongs to another house', async () => {
    const { service, repo } = build({ id: ID, house: { id: 'other' } });
    await expect(service.create(dto, HOUSE)).rejects.toBeInstanceOf(ConflictException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('without an id it behaves as before (no lookup)', async () => {
    const { service, repo } = build();
    await service.create({ ...dto, id: undefined }, HOUSE);
    expect(repo.findOne).not.toHaveBeenCalled();
    expect(repo.save).toHaveBeenCalled();
  });
});
