const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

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

export function todayLocalISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function yesterdayLocalISO(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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

export function currentMonthLocal(): string {
  return todayLocalISO().slice(0, 7);
}
