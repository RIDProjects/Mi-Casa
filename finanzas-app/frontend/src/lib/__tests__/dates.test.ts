import {
  parseLocalDate,
  todayLocalISO,
  currentMonthLocal,
  currentMonthParts,
  toDateInputValue,
  addMonthsClamped,
  daysUntilPaymentDay,
  msUntilNextHavanaMidnight,
  defaultDateForMonth,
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

  it('todayLocalISO and currentMonthLocal use America/Havana even when the device clock is in UTC', () => {
    const RealDate = Date;
    const instant = new RealDate('2026-10-01T03:30:00Z').getTime(); // 2026-09-30 23:30 in Havana
    // Simulates a device whose local clock is UTC: local getters return UTC parts
    // while Intl with an explicit timeZone still resolves the Havana calendar day.
    class UtcDeviceDate extends RealDate {
      constructor(...args: any[]) {
        super((args.length === 0 ? instant : args[0]) as any);
      }
      getFullYear() { return this.getUTCFullYear(); }
      getMonth() { return this.getUTCMonth(); }
      getDate() { return this.getUTCDate(); }
      getHours() { return this.getUTCHours(); }
      getDay() { return this.getUTCDay(); }
    }
    (global as any).Date = UtcDeviceDate;
    try {
      expect(todayLocalISO()).toBe('2026-09-30');
      expect(currentMonthLocal()).toBe('2026-09');
    } finally {
      (global as any).Date = RealDate;
    }
  });

  it('currentMonthParts stays in the previous year just before Havana midnight on Dec 31', () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-01-01T04:30:00Z')); // 2026-12-31 23:30 in Havana
    expect(currentMonthParts()).toEqual({ year: 2026, month: 12 });
    expect(todayLocalISO()).toBe('2026-12-31');
  });

  it('toDateInputValue normalizes ISO timestamps to the Havana calendar day', () => {
    expect(toDateInputValue('2026-02-01T02:00:00.000Z')).toBe('2026-01-31');
    expect(toDateInputValue('2026-11-05')).toBe('2026-11-05');
  });

  describe('addMonthsClamped', () => {
    it('clamps Jan 31 + 1 month to the last day of February', () => {
      expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
      expect(addMonthsClamped('2024-01-31', 1)).toBe('2024-02-29');
    });

    it('clamps Mar 31 - 1 month to the last day of February', () => {
      expect(addMonthsClamped('2026-03-31', -1)).toBe('2026-02-28');
    });

    it('keeps the day when the target month is long enough and rolls the year over', () => {
      expect(addMonthsClamped('2026-05-15', 1)).toBe('2026-06-15');
      expect(addMonthsClamped('2026-11-30', 3)).toBe('2027-02-28');
    });
  });

  describe('daysUntilPaymentDay', () => {
    it('is 0 on the payment day', () => {
      expect(daysUntilPaymentDay(10, '2026-11-10')).toBe(0);
    });

    it('counts the days to the next payment day later this month', () => {
      expect(daysUntilPaymentDay(15, '2026-11-10')).toBe(5);
    });

    it('rolls to next month when the payment day already passed', () => {
      expect(daysUntilPaymentDay(5, '2026-11-10')).toBe(25);
    });

    it('clamps a 31 payment day to the last day of a shorter month', () => {
      expect(daysUntilPaymentDay(31, '2026-11-10')).toBe(20);
      expect(daysUntilPaymentDay(31, '2026-11-30')).toBe(0);
    });
  });

  describe('msUntilNextHavanaMidnight', () => {
    it('returns the time left until midnight in Havana', () => {
      expect(msUntilNextHavanaMidnight(new Date('2026-11-10T23:30:00-05:00'))).toBe(30 * 60 * 1000);
      expect(msUntilNextHavanaMidnight(new Date('2026-11-10T12:00:00-05:00'))).toBe(12 * 60 * 60 * 1000);
    });
  });

  describe('defaultDateForMonth', () => {
    it('keeps today when viewing the current month', () => {
      expect(defaultDateForMonth(2026, 11, '2026-11-10')).toBe('2026-11-10');
    });

    it('falls inside the viewed past month', () => {
      expect(defaultDateForMonth(2026, 10, '2026-11-10')).toBe('2026-10-10');
      expect(defaultDateForMonth(2026, 9, '2026-11-10')).toBe('2026-09-10');
    });

    it('clamps the day to the viewed month length', () => {
      expect(defaultDateForMonth(2026, 2, '2026-01-31')).toBe('2026-02-28');
    });
  });
});
