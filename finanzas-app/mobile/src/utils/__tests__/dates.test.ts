import {
  parseLocalDate,
  todayLocalISO,
  currentMonthLocal,
  yesterdayLocalISO,
  isValidPastOrTodayISO,
  havanaDateParts,
  daysUntilPayDay,
  addMonthsClamped,
  daysInMonth,
} from '../dates';

describe('dates (TZ=America/Havana)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('parseLocalDate keeps the calendar day for date-only strings', () => {
    const d = parseLocalDate('2026-10-10');
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(9);
    expect(d.getDate()).toBe(10);
    expect(d.getHours()).toBe(0);
  });

  it('parseLocalDate passes full ISO timestamps through unchanged', () => {
    const iso = '2026-10-10T15:30:00.000Z';
    expect(parseLocalDate(iso).getTime()).toBe(new Date(iso).getTime());
  });

  it('parseLocalDate passes Date objects through', () => {
    const d = new Date(2026, 0, 5);
    expect(parseLocalDate(d).getTime()).toBe(d.getTime());
  });

  it('todayLocalISO uses the local day late in the evening', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-31T23:30:00-04:00'));
    expect(todayLocalISO()).toBe('2026-10-31');
  });

  it('currentMonthLocal stays in the local month on the last day', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-31T23:30:00-04:00'));
    expect(currentMonthLocal()).toBe('2026-10');
  });

  it('yesterdayLocalISO crosses month and year boundaries', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 0, 1, 12, 0, 0));
    expect(yesterdayLocalISO()).toBe('2025-12-31');
    jest.setSystemTime(new Date(2026, 2, 1, 12, 0, 0));
    expect(yesterdayLocalISO()).toBe('2026-02-28');
  });

  it('isValidPastOrTodayISO accepts today and earlier real dates only', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 10, 30, 12, 0, 0));
    expect(isValidPastOrTodayISO('2026-11-30')).toBe(true);
    expect(isValidPastOrTodayISO('2026-01-05')).toBe(true);
    expect(isValidPastOrTodayISO('2026-12-01')).toBe(false); // future
    expect(isValidPastOrTodayISO('2026-02-30')).toBe(false); // not a real day
    expect(isValidPastOrTodayISO('30/11/2026')).toBe(false);
    expect(isValidPastOrTodayISO('')).toBe(false);
  });
});

describe('America/Havana calendar (S3)', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('todayLocalISO at an instant that is already November in UTC is still October in Havana', () => {
    // 2026-11-01T02:00Z is 22:00 on Oct 31 in Havana (UTC-4, DST ends that night).
    expect(todayLocalISO(new Date('2026-11-01T02:00:00Z'))).toBe('2026-10-31');
    expect(todayLocalISO(new Date('2026-11-01T03:59:00Z'))).toBe('2026-10-31');
    // 05:30Z is 00:30 on Nov 1 in Havana (UTC-5 after clocks go back).
    expect(todayLocalISO(new Date('2026-11-01T05:30:00Z'))).toBe('2026-11-01');
  });

  it('currentMonthLocal stays in October at the very end of October in Havana', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-01T03:59:00Z'));
    expect(currentMonthLocal()).toBe('2026-10');
    jest.setSystemTime(new Date('2026-11-01T05:30:00Z'));
    expect(currentMonthLocal()).toBe('2026-11');
  });

  it('handles the Havana DST change in March', () => {
    expect(todayLocalISO(new Date('2026-03-08T04:30:00Z'))).toBe('2026-03-07'); // 23:30 Mar 7 (UTC-5)
    expect(havanaDateParts(new Date('2026-03-08T05:30:00Z'))).toEqual({ year: 2026, month: 3, day: 8 }); // 01:30 Mar 8 (UTC-4)
  });

  it('new year starts later in Havana than in UTC', () => {
    expect(todayLocalISO(new Date('2027-01-01T04:30:00Z'))).toBe('2026-12-31'); // 23:30 Dec 31 (UTC-5)
    expect(todayLocalISO(new Date('2027-01-01T05:30:00Z'))).toBe('2027-01-01');
  });

  it('does not depend on the device local-time getters', () => {
    // Simulate a device set to UTC: its local getters say Nov 1, but the app
    // must still report the Havana day.
    const getDate = jest.spyOn(Date.prototype, 'getDate').mockReturnValue(1);
    const getMonth = jest.spyOn(Date.prototype, 'getMonth').mockReturnValue(10);
    const getFullYear = jest.spyOn(Date.prototype, 'getFullYear').mockReturnValue(2026);
    try {
      expect(todayLocalISO(new Date('2026-11-01T02:00:00Z'))).toBe('2026-10-31');
      expect(currentMonthLocal(new Date('2026-11-01T02:00:00Z'))).toBe('2026-10');
    } finally {
      getDate.mockRestore();
      getMonth.mockRestore();
      getFullYear.mockRestore();
    }
  });

  it('falls back to Cuba UTC-4/-5 rules when Intl has no time zone support', () => {
    jest.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockImplementation(() => {
      throw new Error('timeZone not supported');
    });
    expect(todayLocalISO(new Date('2026-11-01T02:00:00Z'))).toBe('2026-10-31');
    expect(todayLocalISO(new Date('2026-07-15T03:30:00Z'))).toBe('2026-07-14'); // 23:30 Jul 14 (UTC-4, DST)
    expect(todayLocalISO(new Date('2027-01-01T04:30:00Z'))).toBe('2026-12-31');
    expect(todayLocalISO(new Date('2026-03-08T05:30:00Z'))).toBe('2026-03-08');
  });
});

describe('daysUntilPayDay (S6)', () => {
  it('is 0 on the payment day itself (dates compared, not times)', () => {
    expect(daysUntilPayDay(5, '2026-11-05')).toBe(0);
    expect(daysUntilPayDay(1, '2026-12-01')).toBe(0);
  });

  it('counts the days before payday and moves to next month once it has passed', () => {
    expect(daysUntilPayDay(5, '2026-11-01')).toBe(4);
    expect(daysUntilPayDay(5, '2026-11-06')).toBe(29); // Dec 5
    expect(daysUntilPayDay(1, '2026-12-31')).toBe(1); // Jan 1 next year
  });

  it('clamps a 31st payday to the last day of a shorter month', () => {
    expect(daysUntilPayDay(31, '2026-02-01')).toBe(27); // Feb 28
    expect(daysUntilPayDay(31, '2028-02-01')).toBe(28); // Feb 29 (leap)
    expect(daysUntilPayDay(31, '2026-04-01')).toBe(29); // Apr 30
  });

  it('returns null when the card has no pay day', () => {
    expect(daysUntilPayDay(0, '2026-11-01')).toBeNull();
    expect(daysUntilPayDay(NaN, '2026-11-01')).toBeNull();
  });
});

describe('clamped month arithmetic (S6)', () => {
  it('31 Jan + 1 month lands in February, not March', () => {
    expect(addMonthsClamped(2026, 1, 31, 1)).toEqual({ year: 2026, month: 2, day: 28 });
    expect(addMonthsClamped(2028, 1, 31, 1)).toEqual({ year: 2028, month: 2, day: 29 });
  });

  it('31 Mar - 1 month lands in February', () => {
    expect(addMonthsClamped(2026, 3, 31, -1)).toEqual({ year: 2026, month: 2, day: 28 });
  });

  it('crosses year boundaries', () => {
    expect(addMonthsClamped(2026, 12, 31, 1)).toEqual({ year: 2027, month: 1, day: 31 });
    expect(addMonthsClamped(2027, 1, 31, -1)).toEqual({ year: 2026, month: 12, day: 31 });
    expect(addMonthsClamped(2026, 1, 31, 6)).toEqual({ year: 2026, month: 7, day: 31 });
  });

  it('exposes the length of each month for clamping', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
  });
});
