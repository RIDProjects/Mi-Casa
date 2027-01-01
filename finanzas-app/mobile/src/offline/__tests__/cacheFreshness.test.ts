import {
  canServeCachedResponse,
  isPreviousHavanaMonth,
  staleCachePolicyForUrl,
} from '../cacheFreshness';

// Havana instants used below:
// 2026-10-31 23:00 Havana (still DST, UTC-4) = 2026-11-01T03:00:00Z
const OCT_31_23_HAVANA = new Date('2026-11-01T03:00:00Z').getTime();
// 2026-11-01 00:30 Havana (DST ends 01:00) = 2026-11-01T04:30:00Z
const NOV_1_00_30_HAVANA = new Date('2026-11-01T04:30:00Z');
// 2026-11-01 10:00 Havana (UTC-5) = 2026-11-01T15:00:00Z
const NOV_1_10_HAVANA = new Date('2026-11-01T15:00:00Z');

describe('cacheFreshness', () => {
  describe('isPreviousHavanaMonth', () => {
    it('treats a copy saved on 31 Oct at 23:00 Havana as previous month when read on 1 Nov', () => {
      expect(isPreviousHavanaMonth(OCT_31_23_HAVANA, NOV_1_10_HAVANA)).toBe(true);
      expect(isPreviousHavanaMonth(OCT_31_23_HAVANA, NOV_1_00_30_HAVANA)).toBe(true);
    });

    it('keeps a copy saved at 00:30 Havana on 1 Nov as the current month', () => {
      expect(isPreviousHavanaMonth(NOV_1_00_30_HAVANA.getTime(), NOV_1_10_HAVANA)).toBe(false);
    });

    it('detects the year boundary (31 Dec 23:00 Havana -> 1 Jan)', () => {
      const dec31Havana = new Date('2027-01-01T04:00:00Z').getTime(); // 2026-12-31 23:00 Havana (UTC-5)
      expect(isPreviousHavanaMonth(dec31Havana, new Date('2027-01-01T17:00:00Z'))).toBe(true);
    });

    it('is false for copies saved within the current Havana month', () => {
      expect(isPreviousHavanaMonth(new Date('2026-11-01T04:00:00Z').getTime(), NOV_1_10_HAVANA)).toBe(false);
    });
  });

  describe('staleCachePolicyForUrl', () => {
    it('fails month-scoped endpoints whose payload is money of the current month', () => {
      expect(staleCachePolicyForUrl('/summary')).toBe('fail');
      expect(staleCachePolicyForUrl('/budget')).toBe('fail');
    });

    it('only warns on the remaining month-scoped endpoints without a month parameter', () => {
      expect(staleCachePolicyForUrl('/net-worth')).toBe('notice');
      expect(staleCachePolicyForUrl('/emergency-fund/coverage')).toBe('notice');
      expect(staleCachePolicyForUrl('/emergency-fund-coverage')).toBe('notice');
      expect(staleCachePolicyForUrl('/purchases/lists')).toBe('notice');
      expect(staleCachePolicyForUrl('/purchase-lists')).toBe('notice');
    });

    it('does not restrict endpoints that take an explicit month parameter', () => {
      expect(staleCachePolicyForUrl('/summary/budget-spending?month=2026-10')).toBeNull();
      expect(staleCachePolicyForUrl('/household-expenses?month=2026-10')).toBeNull();
      expect(staleCachePolicyForUrl('/transactions?year=2026&month=10')).toBeNull();
    });

    it('ignores the base URL when a full URL is given', () => {
      expect(staleCachePolicyForUrl('http://10.0.2.2:3001/api/v1/summary')).toBe('fail');
    });
  });

  describe('canServeCachedResponse', () => {
    it('allows last month cache for /summary only while it is the same Havana month', () => {
      expect(canServeCachedResponse('/summary', OCT_31_23_HAVANA, NOV_1_10_HAVANA)).toBe(false);
      expect(canServeCachedResponse('/summary', NOV_1_00_30_HAVANA.getTime(), NOV_1_10_HAVANA)).toBe(true);
    });

    it('allows last month cache for /net-worth (served with the saved-on notice)', () => {
      expect(canServeCachedResponse('/net-worth', OCT_31_23_HAVANA, NOV_1_10_HAVANA)).toBe(true);
    });

    it('allows last month cache for endpoints scoped by an explicit month parameter', () => {
      expect(canServeCachedResponse('/household-expenses?month=2026-10', OCT_31_23_HAVANA, NOV_1_10_HAVANA)).toBe(true);
    });
  });
});
