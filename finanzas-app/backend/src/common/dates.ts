import { Logger } from '@nestjs/common';

export const DEFAULT_APP_TIMEZONE = 'America/Havana';

let warnedTimezone: string | undefined;

function isValidTimezone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

// An invalid APP_TIMEZONE would make every Intl call throw a RangeError, so
// fall back to the default and warn once per distinct bad value.
function appTimezone(): string {
  const zone = process.env.APP_TIMEZONE;
  if (!zone) return DEFAULT_APP_TIMEZONE;
  if (isValidTimezone(zone)) return zone;
  if (warnedTimezone !== zone) {
    warnedTimezone = zone;
    new Logger('Dates').warn(`Invalid APP_TIMEZONE "${zone}", falling back to ${DEFAULT_APP_TIMEZONE}`);
  }
  return DEFAULT_APP_TIMEZONE;
}

// Calendar date (YYYY-MM-DD) of `now` in the app timezone. The 'en-CA'
// locale formats as YYYY-MM-DD.
export function todayInAppTimezone(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: appTimezone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function currentMonthInAppTimezone(now: Date = new Date()): string {
  return todayInAppTimezone(now).slice(0, 7);
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

// YYYY-MM-DD for the given year/month (1-12), with `day` clamped to the last
// day of that month (e.g. day 31 in February -> 28/29).
export function clampDay(year: number, month: number, day: number): string {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(day, lastDay))}`;
}

// Adds `months` to a YYYY-MM-DD string, keeping the original day when the
// target month has it and clamping to the month end otherwise.
export function addMonthsClamped(ymd: string, months: number): string {
  const [year, month, day] = ymd.slice(0, 10).split('-').map(Number);
  const index = year * 12 + (month - 1) + months;
  return clampDay(Math.floor(index / 12), (index % 12) + 1, day);
}

// YYYY-MM of the month `months` away from a YYYY-MM string. Pure month
// arithmetic, never Date.setMonth, so the day of the month can't overflow into
// the next month (e.g. shiftMonth('2026-03', -1) === '2026-02').
export function shiftMonth(ym: string, months: number): string {
  const [year, month] = ym.slice(0, 7).split('-').map(Number);
  const index = year * 12 + (month - 1) + months;
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1)}`;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
// Wall-clock timestamp with no zone (e.g. 2026-02-01T00:30:00): the client
// already expressed its local calendar date, so no instant conversion applies.
const WALL_CLOCK_NO_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

// Normalizes a date-only input to YYYY-MM-DD in the app timezone. A plain
// YYYY-MM-DD is kept as-is; an ISO timestamp is an instant, so its calendar
// date is the one in America/Havana (2026-02-01T02:00:00Z -> 2026-01-31).
export function normalizeDateToAppTimezone(value: string): string {
  if (typeof value !== 'string') return value;
  const raw = value.trim();
  if (DATE_ONLY.test(raw)) return raw;
  if (WALL_CLOCK_NO_ZONE.test(raw)) return raw.slice(0, 10);
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return todayInAppTimezone(parsed);
}

// Whole calendar days from `fromYmd` to `toYmd` (negative if `toYmd` is earlier).
export function daysBetween(fromYmd: string, toYmd: string): number {
  const toUtc = (ymd: string) => {
    const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(toYmd) - toUtc(fromYmd)) / 86400000);
}
