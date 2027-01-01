import {
  todayInAppTimezone,
  currentMonthInAppTimezone,
  clampDay,
  addMonthsClamped,
  daysBetween,
  shiftMonth,
  normalizeDateToAppTimezone,
} from './dates';

describe('app timezone dates', () => {
  const original = process.env.APP_TIMEZONE;
  afterEach(() => {
    jest.useRealTimers();
    if (original === undefined) delete process.env.APP_TIMEZONE;
    else process.env.APP_TIMEZONE = original;
  });

  it('defaults to America/Havana', () => {
    delete process.env.APP_TIMEZONE;
    jest.useFakeTimers().setSystemTime(new Date('2026-11-01T02:00:00Z'));
    expect(todayInAppTimezone()).toBe('2026-10-31');
    expect(currentMonthInAppTimezone()).toBe('2026-10');
  });

  it('honours APP_TIMEZONE', () => {
    process.env.APP_TIMEZONE = 'UTC';
    jest.useFakeTimers().setSystemTime(new Date('2026-11-01T02:00:00Z'));
    expect(todayInAppTimezone()).toBe('2026-11-01');
    expect(currentMonthInAppTimezone()).toBe('2026-11');
  });
});

describe('calendar date helpers', () => {
  it('clampDay clamps to the last day of the month', () => {
    expect(clampDay(2027, 2, 31)).toBe('2027-02-28');
    expect(clampDay(2028, 2, 31)).toBe('2028-02-29');
    expect(clampDay(2026, 4, 31)).toBe('2026-04-30');
    expect(clampDay(2026, 1, 31)).toBe('2026-01-31');
    expect(clampDay(2026, 5, 7)).toBe('2026-05-07');
  });

  it('addMonthsClamped clamps and rolls over years', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2026-01-31', 2)).toBe('2026-03-31');
    expect(addMonthsClamped('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonthsClamped('2026-05-31', 0)).toBe('2026-05-31');
    expect(addMonthsClamped('2026-12-31', 14)).toBe('2028-02-29');
  });

  it('daysBetween counts calendar days', () => {
    expect(daysBetween('2026-10-31', '2026-10-31')).toBe(0);
    expect(daysBetween('2026-10-31', '2026-11-03')).toBe(3);
    expect(daysBetween('2026-11-03', '2026-10-31')).toBe(-3);
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31);
  });

  it('falls back to America/Havana on an invalid APP_TIMEZONE without throwing', () => {
    process.env.APP_TIMEZONE = 'Not/AZone';
    jest.useFakeTimers().setSystemTime(new Date('2026-11-01T02:00:00Z'));
    expect(() => todayInAppTimezone()).not.toThrow();
    expect(todayInAppTimezone()).toBe('2026-10-31');
    expect(currentMonthInAppTimezone()).toBe('2026-10');
  });
});

describe('shiftMonth', () => {
  it('moves whole months without day overflow', () => {
    expect(shiftMonth('2026-03', -1)).toBe('2026-02');
    expect(shiftMonth('2026-08', -5)).toBe('2026-03');
    expect(shiftMonth('2026-01', -5)).toBe('2025-08');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-11', -3)).toBe('2026-08');
  });

  it('rounds trips through a year boundary', () => {
    expect(shiftMonth('2026-02', -3)).toBe('2025-11');
    expect(shiftMonth('2025-11', 3)).toBe('2026-02');
  });
});

describe('normalizeDateToAppTimezone', () => {
  const original = process.env.APP_TIMEZONE;
  afterEach(() => {
    if (original === undefined) delete process.env.APP_TIMEZONE;
    else process.env.APP_TIMEZONE = original;
  });

  it('keeps a plain YYYY-MM-DD date unchanged', () => {
    delete process.env.APP_TIMEZONE;
    expect(normalizeDateToAppTimezone('2026-02-01')).toBe('2026-02-01');
  });

  it('maps an ISO timestamp to the Havana calendar date (2026-02-01T02:00Z -> 2026-01-31)', () => {
    delete process.env.APP_TIMEZONE;
    expect(normalizeDateToAppTimezone('2026-02-01T02:00:00Z')).toBe('2026-01-31');
    expect(normalizeDateToAppTimezone('2026-02-01T02:00:00.000Z')).toBe('2026-01-31');
  });

  it('keeps the same day when the instant falls inside the Havana day', () => {
    delete process.env.APP_TIMEZONE;
    expect(normalizeDateToAppTimezone('2026-02-01T15:00:00Z')).toBe('2026-02-01');
  });

  it('respects explicit offsets as instants', () => {
    delete process.env.APP_TIMEZONE;
    expect(normalizeDateToAppTimezone('2026-02-01T22:00:00-05:00')).toBe('2026-02-01');
    expect(normalizeDateToAppTimezone('2026-02-01T02:00:00+00:00')).toBe('2026-01-31');
  });

  it('treats a wall-clock timestamp without zone as its own calendar date', () => {
    delete process.env.APP_TIMEZONE;
    expect(normalizeDateToAppTimezone('2026-02-01T00:30:00')).toBe('2026-02-01');
  });

  it('honours APP_TIMEZONE', () => {
    process.env.APP_TIMEZONE = 'UTC';
    expect(normalizeDateToAppTimezone('2026-02-01T02:00:00Z')).toBe('2026-02-01');
  });

  it('returns invalid input untouched', () => {
    delete process.env.APP_TIMEZONE;
    expect(normalizeDateToAppTimezone('not-a-date')).toBe('not-a-date');
  });
});
