import { ConflictException } from '@nestjs/common';
import { PurchasesService } from './purchases.service';

/** The phone generates the real id of a new shopping line, so a retried send never duplicates it. */
describe('PurchasesService client ids', () => {
  const HOUSE = 'house-1';
  const LIST = 'list-1';
  const ID = '3a6c8e9f-1b2d-4c5e-9f70-8a1b2c3d4e55';
  const dto = { name: 'Arroz', quantity: 2, unitPrice: 300 };

  function build(found: any = null) {
    const listRepo: any = { findOne: jest.fn().mockResolvedValue({ id: LIST }) };
    const itemRepo: any = {
      create: jest.fn((d) => d),
      save: jest.fn(async (d) => ({ createdAt: new Date(), ...d })),
      findOne: jest.fn().mockResolvedValue(found),
    };
    const budget: any = {};
    return { service: new PurchasesService(listRepo, itemRepo, budget), itemRepo };
  }

  it('stores a new line under the id the client sent', async () => {
    const { service, itemRepo } = build();
    const res: any = await service.addItem(LIST, HOUSE, { ...dto, id: ID });
    expect(itemRepo.save).toHaveBeenCalledWith(expect.objectContaining({ id: ID }));
    expect(res.id).toBe(ID);
  });

  it('without an id it behaves as before', async () => {
    const { service, itemRepo } = build();
    await service.addItem(LIST, HOUSE, dto);
    expect(itemRepo.findOne).not.toHaveBeenCalled();
  });

  it('a retry of an id already stored in this house returns it and saves nothing', async () => {
    const stored = { id: ID, name: 'Arroz', quantity: 2, unitPrice: 300, status: 'pending', list: { id: LIST, house: { id: HOUSE } }, createdAt: new Date() };
    const { service, itemRepo } = build(stored);
    const res: any = await service.addItem(LIST, HOUSE, { ...dto, id: ID });
    expect(res.id).toBe(ID);
    expect(itemRepo.save).not.toHaveBeenCalled();
  });

  it('refuses an id that belongs to another house', async () => {
    const { service, itemRepo } = build({ id: ID, list: { id: 'x', house: { id: 'other-house' } } });
    await expect(service.addItem(LIST, HOUSE, { ...dto, id: ID })).rejects.toBeInstanceOf(ConflictException);
    expect(itemRepo.save).not.toHaveBeenCalled();
  });
});
