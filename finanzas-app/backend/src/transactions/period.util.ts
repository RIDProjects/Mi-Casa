import { BadRequestException } from '@nestjs/common';
import { currentMonthInAppTimezone } from '../common/dates';

function parseIntParam(raw: string | undefined, name: string, min: number, max: number): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (!/^\d+$/.test(String(raw))) throw new BadRequestException(`${name} inválido`);
  const value = parseInt(String(raw), 10);
  if (value < min || value > max) throw new BadRequestException(`${name} fuera de rango (${min}-${max})`);
  return value;
}

/**
 * Validates the `year`/`month` query params; missing values fall back to the
 * current month in the app timezone (America/Havana), never the server clock.
 */
export function parsePeriod(year?: string, month?: string, now: Date = new Date()): { year: number; month: number } {
  const [appYear, appMonth] = currentMonthInAppTimezone(now).split('-').map(Number);
  return {
    year: parseIntParam(year, 'year', 1970, 9999) ?? appYear,
    month: parseIntParam(month, 'month', 1, 12) ?? appMonth,
  };
}
