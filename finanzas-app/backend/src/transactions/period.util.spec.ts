import { BadRequestException } from '@nestjs/common';
import { parsePeriod } from './period.util';

describe('parsePeriod', () => {
  const originalTz = process.env.APP_TIMEZONE;
  afterEach(() => {
    jest.useRealTimers();
    if (originalTz === undefined) delete process.env.APP_TIMEZONE;
    else process.env.APP_TIMEZONE = originalTz;
  });

  it('comes from the app timezone helper, not the server clock (APP_TIMEZONE=UTC)', () => {
    // 2026-12-01T02:00Z is December in UTC but November in Havana: the helper must win.
    process.env.APP_TIMEZONE = 'UTC';
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    expect(parsePeriod()).toEqual({ year: 2026, month: 12 });
  });

  it('defaults to the month in America/Havana, not the server clock', () => {
    // 2026-12-01T02:00Z is still Nov 30 21:00 in Havana.
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T02:00:00Z'));
    expect(parsePeriod()).toEqual({ year: 2026, month: 11 });
  });

  it('falls back to Havana for a missing year too', () => {
    // 2027-01-01T03:00Z is still Dec 31 22:00 in Havana.
    jest.useFakeTimers().setSystemTime(new Date('2027-01-01T03:00:00Z'));
    expect(parsePeriod(undefined, '03')).toEqual({ year: 2026, month: 3 });
  });

  it('honours explicit year/month and validates their range', () => {
    expect(parsePeriod('2025', '07')).toEqual({ year: 2025, month: 7 });
    expect(() => parsePeriod('2025', '13')).toThrow(BadRequestException);
    expect(() => parsePeriod('abc', '1')).toThrow(BadRequestException);
  });
});
