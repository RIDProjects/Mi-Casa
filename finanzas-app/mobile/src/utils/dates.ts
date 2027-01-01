const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export const HAVANA_TIME_ZONE = 'America/Havana';

const pad = (n: number): string => String(n).padStart(2, '0');

export interface HavanaParts {
  year: number;
  /** 1-12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export interface LocalDateParts {
  year: number;
  /** 1-12 */
  month: number;
  day: number;
}

// `new Date('2026-10-10')` is UTC midnight, which renders as the previous day
// in UTC-4/-5. Date-only strings are built from parts in local time instead;
// full timestamps and Date objects are passed through unchanged.
export function parseLocalDate(value: string | Date): Date {
  if (value instanceof Date) return value;
  const match = DATE_ONLY.exec(value);
  if (!match) return new Date(value);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

// --- America/Havana calendar -------------------------------------------------
// Every "today"/"current month" in the app is the Havana calendar day, never
// the server's or device's time zone (S3). Intl with an explicit timeZone is
// used when the runtime supports it (Hermes/Expo 58 does); a numeric fallback
// with Cuba's UTC-4 (DST) / UTC-5 rules keeps the app correct on runtimes
// without IANA time zone data.

const formatParts = (formatter: Intl.DateTimeFormat, date: Date): HavanaParts => {
  const parts = formatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): number => {
    const found = parts.find((p) => p.type === type);
    return found ? Number(found.value) : NaN;
  };
  const hour = get('hour');
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: hour === 24 ? 0 : hour,
    minute: get('minute'),
    second: get('second'),
  };
};

const isValidParts = (p: HavanaParts): boolean =>
  [p.year, p.month, p.day, p.hour, p.minute, p.second].every((n) => Number.isFinite(n));

// Second Sunday of March at 00:00 local standard time (05:00 UTC) and first
// Sunday of November at 01:00 local daylight time (05:00 UTC).
const nthSundayOfMonth = (year: number, monthIndex: number, nth: number): number => {
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  return 1 + ((7 - firstWeekday) % 7) + (nth - 1) * 7;
};

const cubaOffsetHours = (ts: number): number => {
  const year = new Date(ts).getUTCFullYear();
  const dstStart = Date.UTC(year, 2, nthSundayOfMonth(year, 2, 2), 5);
  const dstEnd = Date.UTC(year, 10, nthSundayOfMonth(year, 10, 1), 5);
  return ts >= dstStart && ts < dstEnd ? -4 : -5;
};

/** Numeric Havana fallback for runtimes without IANA time zone support. */
const cubaParts = (date: Date): HavanaParts => {
  const ts = date.getTime();
  const shifted = new Date(ts + cubaOffsetHours(ts) * 3600000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
};

let cachedFormatter: Intl.DateTimeFormat | null | undefined;

/**
 * Formatter validated against two fixed Havana instants (winter UTC-5, summer
 * UTC-4). Engines that accept the `timeZone` option but ignore it would report
 * a different hour; those fall back to the numeric Cuba rules too.
 */
const getHavanaFormatter = (): Intl.DateTimeFormat | null => {
  if (cachedFormatter !== undefined) return cachedFormatter;
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: HAVANA_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const winter = formatParts(formatter, new Date('2026-01-15T12:00:00Z'));
    const summer = formatParts(formatter, new Date('2026-07-15T12:00:00Z'));
    const ok =
      isValidParts(winter) &&
      isValidParts(summer) &&
      winter.hour === 7 &&
      summer.hour === 8 &&
      winter.day === 15 &&
      summer.day === 15;
    cachedFormatter = ok ? formatter : null;
  } catch {
    cachedFormatter = null;
  }
  return cachedFormatter;
};

/** Calendar parts of an instant in America/Havana (with a safe fallback). */
export function havanaParts(date: Date = new Date()): HavanaParts {
  const formatter = getHavanaFormatter();
  if (formatter) {
    try {
      const parts = formatParts(formatter, date);
      if (isValidParts(parts)) return parts;
    } catch {
      // fall through to the numeric Cuba rules
    }
  }
  return cubaParts(date);
}

/** Havana calendar date of an instant. */
export function havanaDateParts(date: Date = new Date()): LocalDateParts {
  const { year, month, day } = havanaParts(date);
  return { year, month, day };
}

export function todayLocalISO(now: Date = new Date()): string {
  const { year, month, day } = havanaDateParts(now);
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function yesterdayLocalISO(now: Date = new Date()): string {
  const { year, month, day } = havanaDateParts(now);
  const previous = new Date(Date.UTC(year, month - 1, day - 1));
  return `${previous.getUTCFullYear()}-${pad(previous.getUTCMonth() + 1)}-${pad(previous.getUTCDate())}`;
}

/** True for a real calendar day written AAAA-MM-DD that is today or earlier. */
export function isValidPastOrTodayISO(value: string): boolean {
  const match = DATE_ONLY.exec(value.trim());
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return false;
  return value.trim() <= todayLocalISO();
}

export function currentMonthLocal(now: Date = new Date()): string {
  return todayLocalISO(now).slice(0, 7);
}

/** Length of a calendar month (`month` is 1-12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Adds months keeping the day inside the target month: 31 Jan + 1 month is
 * 28/29 Feb, never 2/3 March (S6).
 */
export function addMonthsClamped(year: number, month: number, day: number, months: number): LocalDateParts {
  const total = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(total / 12);
  const targetMonth = (((total % 12) + 12) % 12) + 1;
  const targetDay = Math.min(Math.max(day, 1), daysInMonth(targetYear, targetMonth));
  return { year: targetYear, month: targetMonth, day: targetDay };
}

/**
 * Days from today until the next payment day, comparing calendar dates only:
 * 0 on the payment day itself, and the pay day is clamped to the last day of
 * shorter months (S6). `todayISO` is the Havana day.
 */
export function daysUntilPayDay(payDay: number, todayISO: string = todayLocalISO()): number | null {
  const dueDay = Number(payDay);
  if (!Number.isFinite(dueDay) || dueDay <= 0) return null;
  const match = DATE_ONLY.exec(todayISO);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const today = Date.UTC(year, month - 1, day);
  const dueIn = (y: number, m: number) => Date.UTC(y, m - 1, Math.min(Math.floor(dueDay), daysInMonth(y, m)));

  let due = dueIn(year, month);
  if (due < today) {
    const next = addMonthsClamped(year, month, 1, 1);
    due = dueIn(next.year, next.month);
  }
  return Math.round((due - today) / 86400000);
}
