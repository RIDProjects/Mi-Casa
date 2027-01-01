const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

// The app's business day is the Havana calendar day, never the device clock.
export const APP_TIMEZONE = 'America/Havana';

const pad = (n: number): string => String(n).padStart(2, '0');

// `new Date('2026-10-10')` is UTC midnight, which renders as the previous day
// in UTC-4/-5. Date-only strings are built from parts in local time instead;
// full timestamps and Date objects are passed through unchanged.
export function parseLocalDate(value: string | Date): Date {
  if (value instanceof Date) return value;
  const match = DATE_ONLY.exec(value);
  if (!match) return new Date(value);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

let partsFormatter: Intl.DateTimeFormat | null = null;

function getPartsFormatter(): Intl.DateTimeFormat {
  if (!partsFormatter) {
    partsFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: APP_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
  }
  return partsFormatter;
}

function appDateParts(date: Date = new Date()): {
  year: number; month: number; day: number; hour: number; minute: number; second: number;
} {
  const parts = getPartsFormatter().formatToParts(date);
  const value = (type: string): number => Number(parts.find(p => p.type === type)?.value ?? 0);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

export function todayLocalISO(now: Date = new Date()): string {
  const { year, month, day } = appDateParts(now);
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function currentMonthLocal(now: Date = new Date()): string {
  return todayLocalISO(now).slice(0, 7);
}

export function currentMonthParts(now: Date = new Date()): { year: number; month: number } {
  const { year, month } = appDateParts(now);
  return { year, month };
}

/** Hour of day (0-23) in America/Havana. */
export function hourLocal(now: Date = new Date()): number {
  return appDateParts(now).hour;
}

/**
 * Normalizes a date value to a `YYYY-MM-DD` string in America/Havana.
 * Date-only strings pass through; timestamps convert to their Havana day.
 */
export function toDateInputValue(value: string | Date | null | undefined): string {
  if (value == null || value === '') return todayLocalISO();
  if (value instanceof Date) return todayLocalISO(value);
  const text = String(value);
  if (DATE_ONLY.test(text)) return text;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return todayLocalISO();
  return todayLocalISO(parsed);
}

/** Last calendar day of a 1-based month. */
export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Clamped month arithmetic on a date-only string: "31 Jan + 1 month" is
 * 28/29 Feb instead of overflowing into March.
 */
export function addMonthsClamped(dateISO: string, months: number): string {
  const match = DATE_ONLY.exec(dateISO);
  if (!match) return dateISO;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const total = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(total / 12);
  const targetMonth = ((total % 12) + 12) % 12 + 1;
  const targetDay = Math.min(day, lastDayOfMonth(targetYear, targetMonth));
  return `${targetYear}-${pad(targetMonth)}-${pad(targetDay)}`;
}

/**
 * Default date for a new record created while viewing a month: today when
 * viewing the current month, otherwise today's day clamped into that month.
 */
export function defaultDateForMonth(year: number, month: number, todayISO: string = todayLocalISO()): string {
  const viewed = `${year}-${pad(month)}`;
  if (viewed === todayISO.slice(0, 7)) return todayISO;
  const day = Math.min(Number(todayISO.slice(8, 10)) || 1, lastDayOfMonth(year, month));
  return `${viewed}-${pad(day)}`;
}

/**
 * Days from `todayISO` until the next payment day (clamped to the month's
 * length). 0 means the payment is today.
 */
export function daysUntilPaymentDay(payDay: number, todayISO: string = todayLocalISO()): number {
  const match = DATE_ONLY.exec(todayISO);
  if (!match || !payDay) return 0;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  let targetYear = year;
  let targetMonth = month;
  let targetDay = Math.min(payDay, lastDayOfMonth(year, month));
  if (targetDay < day) {
    targetMonth = month + 1;
    if (targetMonth > 12) {
      targetMonth = 1;
      targetYear += 1;
    }
    targetDay = Math.min(payDay, lastDayOfMonth(targetYear, targetMonth));
  }

  const todayUtc = Date.UTC(year, month - 1, day);
  const targetUtc = Date.UTC(targetYear, targetMonth - 1, targetDay);
  return Math.round((targetUtc - todayUtc) / 86400000);
}

/** Milliseconds until the next midnight in America/Havana. */
export function msUntilNextHavanaMidnight(now: Date = new Date()): number {
  const { year, month, day, hour, minute, second } = appDateParts(now);
  const nowWallMs = Date.UTC(year, month - 1, day, hour, minute, second, now.getUTCMilliseconds());
  const nextMidnightWallMs = Date.UTC(year, month - 1, day + 1);
  return Math.max(0, nextMidnightWallMs - nowWallMs);
}
