import { ConflictException } from '@nestjs/common';
import { isUniqueViolation, reuseByClientId, saveOrReuse } from './client-id';

describe('client ids (idempotent creates)', () => {
  const HOUSE = 'house-1';

  describe('reuseByClientId', () => {
    it('returns null without calling the database when no id was sent', async () => {
      const load = jest.fn();
      expect(await reuseByClientId(undefined, HOUSE, load)).toBeNull();
      expect(load).not.toHaveBeenCalled();
    });

    it('returns null when the id is new', async () => {
      expect(await reuseByClientId('id-1', HOUSE, async () => null)).toBeNull();
    });

    it('returns the stored row when it belongs to the same house', async () => {
      const row = { id: 'id-1' };
      expect(await reuseByClientId('id-1', HOUSE, async () => ({ row, ownerHouseId: HOUSE }))).toBe(row);
    });

    it('rejects an id that already belongs to another house', async () => {
      await expect(reuseByClientId('id-1', HOUSE, async () => ({ row: {}, ownerHouseId: 'other' }))).rejects.toBeInstanceOf(ConflictException);
    });

    it('rejects an id whose row has no house', async () => {
      await expect(reuseByClientId('id-1', HOUSE, async () => ({ row: {}, ownerHouseId: null }))).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('saveOrReuse', () => {
    it('returns what save returns', async () => {
      expect(await saveOrReuse(async () => 'saved', async () => 'never')).toBe('saved');
    });

    it('when a concurrent request already stored the same id, returns that row', async () => {
      const dup = Object.assign(new Error('duplicate key'), { code: '23505' });
      expect(await saveOrReuse(async () => { throw dup; }, async () => 'existing')).toBe('existing');
    });

    it('recognises the driver-wrapped unique violation too', async () => {
      const dup = Object.assign(new Error('x'), { driverError: { code: '23505' } });
      expect(await saveOrReuse(async () => { throw dup; }, async () => 'existing')).toBe('existing');
    });

    it('rethrows other errors, and a unique violation that has nothing to reuse', async () => {
      await expect(saveOrReuse(async () => { throw new Error('boom'); }, async () => 'x')).rejects.toThrow('boom');
      const dup = Object.assign(new Error('dup'), { code: '23505' });
      await expect(saveOrReuse(async () => { throw dup; }, async () => null)).rejects.toThrow('dup');
    });
  });

  it('isUniqueViolation only matches Postgres unique violations', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
    expect(isUniqueViolation({ driverError: { code: '23505' } })).toBe(true);
    expect(isUniqueViolation({ code: '23503' })).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });
});
