import { parseLocalDate, todayLocalISO, currentMonthLocal, yesterdayLocalISO, isValidPastOrTodayISO } from '../dates';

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
