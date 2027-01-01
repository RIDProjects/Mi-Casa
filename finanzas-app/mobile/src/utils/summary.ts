import { MonthlySummary } from '../types';
import { havanaDateParts } from './dates';

const num = (value: unknown): number => Number(value) || 0;

/**
 * GET /summary returns a nested payload (budget, emergencyFund, localCurrency…).
 * The dashboard consumes a flat shape; reading the raw response directly left
 * every field undefined and the screen stuck on zeros.
 */
export function toMonthlySummary(raw: any): MonthlySummary {
  // The summary describes the current month in Havana, not the device's UTC month (S3).
  const { year, month } = havanaDateParts();
  const totalIngresos = num(raw?.budget?.totalIncome);
  const totalGastos = num(raw?.budget?.totalExpenses);
  const balance = raw?.budget?.available != null
    ? num(raw.budget.available)
    : totalIngresos - totalGastos;

  const rawMonth = raw?.month;
  const hasMonth = rawMonth != null && typeof rawMonth === 'object';
  const monthIncome = hasMonth ? num(rawMonth.income) : undefined;
  const monthSpent = hasMonth ? num(rawMonth.spent) : undefined;
  const monthRemaining = hasMonth
    ? (rawMonth.remaining != null ? num(rawMonth.remaining) : (monthIncome ?? 0) - (monthSpent ?? 0))
    : undefined;

  return {
    month,
    year,
    totalIngresos,
    totalGastos,
    balance,
    emergencyFund: num(raw?.emergencyFund?.current),
    savingsRate: hasMonth
      ? ((monthIncome ?? 0) > 0 ? ((monthRemaining ?? 0) / (monthIncome ?? 0)) * 100 : undefined)
      : totalIngresos > 0 ? (balance / totalIngresos) * 100 : undefined,
    currency: raw?.localCurrency || undefined,
    monthIncome,
    monthSpent,
    monthRemaining,
  };
}
