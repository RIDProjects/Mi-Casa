import { ConflictException } from '@nestjs/common';
import { PurchasesService } from './purchases.service';

/** The month's shopping list can be created on the phone without a connection, under an id the phone chose. */
describe('PurchasesService.createList client ids', () => {
  const HOUSE = 'house-1';
  const ID = '3a6c8e9f-1b2d-4c5e-9f70-8a1b2c3d4e55';
  const dto: any = { id: ID, name: '2026-12' };

  const build = (stored: any = null) => {
    const listRepo: any = {
      create: jest.fn((d: any) => d),
      save: jest.fn(async (d: any) => ({ ...d })),
      findOne: jest.fn().mockResolvedValue(stored),
    };
    return { service: new PurchasesService(listRepo, {} as any, {} as any), listRepo };
  };

  it('stores the list under the id the app generated', async () => {
    const { service, listRepo } = build();
    const res: any = await service.createList(dto, HOUSE);
    expect(listRepo.create).toHaveBeenCalledWith(expect.objectContaining({ id: ID, house: { id: HOUSE } }));
    expect(res.id).toBe(ID);
  });

  it('sending it again returns the stored list and saves nothing', async () => {
    const stored = { id: ID, name: '2026-12', house: { id: HOUSE } };
    const { service, listRepo } = build(stored);
    expect(await service.createList(dto, HOUSE)).toBe(stored);
    expect(listRepo.save).not.toHaveBeenCalled();
  });

  it('refuses an id that belongs to another house', async () => {
    const { service, listRepo } = build({ id: ID, house: { id: 'other' } });
    await expect(service.createList(dto, HOUSE)).rejects.toBeInstanceOf(ConflictException);
    expect(listRepo.save).not.toHaveBeenCalled();
  });

  it('without an id it behaves as before (no lookup)', async () => {
    const { service, listRepo } = build();
    await service.createList({ name: '2026-12' }, HOUSE);
    expect(listRepo.findOne).not.toHaveBeenCalled();
    expect(listRepo.save).toHaveBeenCalled();
  });
});
