import type { QueryClient } from '@tanstack/react-query';
import { AutoDebtLine, Budget, BudgetCategory, Periodicity } from '../../types';

// Mirrors backend PERIODICITY_FACTOR (backend/src/budget/budget.service.ts)
export const PERIODICITY_FACTOR: Record<Periodicity, number> = {
  daily: 1 / 30,
  weekly: 12 / 52,
  biweekly: 1 / 2,
  monthly: 1,
  bimonthly: 2,
  quarterly: 3,
  fourmonthly: 4,
  semiannual: 6,
  annual: 12,
};

export const PERIODICITY_LABELS: Record<Periodicity, string> = {
  daily: 'Diario',
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
  bimonthly: 'Bimestral',
  quarterly: 'Trimestral',
  fourmonthly: 'Cuatrimestral',
  semiannual: 'Semestral',
  annual: 'Anual',
};

export const PERIODICITY_OPTIONS = (Object.keys(PERIODICITY_LABELS) as Periodicity[]).map((value) => ({
  value,
  label: PERIODICITY_LABELS[value],
}));

export const INCOME_TYPE_LABELS: Record<string, string> = {
  salary: 'Salario',
  investment: 'Inversiones',
  business: 'Negocio',
  rental: 'Alquiler',
  freelance: 'Freelance',
  extras: 'Extras',
  other: 'Otro',
  // legacy values the web still renders
  fixed: 'Fijo',
  variable: 'Variable',
  salario_estatal: 'Salario',
  tcp: 'Freelance',
  remesas: 'Extras',
  mipyme: 'Negocio',
};

export const INCOME_TYPE_OPTIONS = ['salary', 'investment', 'business', 'rental', 'freelance', 'extras', 'other'].map(
  (value) => ({ value, label: INCOME_TYPE_LABELS[value] }),
);

export const toMonthly = (amount: number, periodicity: Periodicity) =>
  Number(amount) / PERIODICITY_FACTOR[periodicity];

export type Rates = Record<string, number | null> | undefined;

/** Amount in local currency; null when the line's currency has no rate. Without rates, amounts are kept as is. */
export const toLocal = (amount: number, currencyCode: string | null | undefined, rates: Rates): number | null => {
  if (!rates || !currencyCode) return amount;
  const rate = rates[currencyCode];
  return rate == null ? null : amount * rate;
};

export const categoryMonthlyTotal = (cat: BudgetCategory, rates?: Rates) =>
  cat.expenses.reduce((s, e) => s + (toLocal(toMonthly(e.amount, e.periodicity), e.currencyCode, rates) ?? 0), 0);

/** The backend attaches debt payments as `autoDebtLines` instead of expenses; they belong to the 'Deudas' category. */
export const isDebtsCategory = (cat: BudgetCategory) => cat.name.trim().toLowerCase() === 'deudas';

export const categoryAutoLines = (cat: BudgetCategory, budget: Pick<Budget, 'autoDebtLines'>): AutoDebtLine[] =>
  isDebtsCategory(cat) ? budget.autoDebtLines ?? [] : [];

/**
 * Budgeted vs real spend of the month for the budget category named `name` (first same-name match,
 * case-insensitive, like the backend's spend rule). Null when there is no such category, no spend
 * data, or nothing budgeted for it.
 */
export const categoryBudgetRoom = (
  budget: Pick<Budget, 'categories' | 'autoDebtLines' | 'rates'> | null | undefined,
  spending: { categories: { categoryId: string; spent: number }[] } | null | undefined,
  name: string,
): { budgeted: number; spent: number } | null => {
  if (!budget || !spending || !name) return null;
  const cat = (budget.categories ?? []).find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!cat) return null;
  const budgeted = categoryMonthlyTotal(cat, budget.rates) + categoryAutoLines(cat, budget).reduce((s, l) => s + Number(l.monthlyAmount), 0);
  if (budgeted <= 0) return null;
  return { budgeted, spent: spending.categories.find((c) => c.categoryId === cat.id)?.spent ?? 0 };
};

export const errorMessage = (err: any): string => {
  const msg = err?.response?.data?.message || err?.message || 'Error al guardar';
  return Array.isArray(msg) ? msg.join(', ') : msg;
};

/** Parses a user-typed amount; returns NaN for empty or malformed input. */
export const parseAmount = (raw: string): number => (raw.trim() === '' ? NaN : Number(raw.replace(',', '.')));

export const invalidateBudget = (qc: QueryClient) => {
  qc.invalidateQueries({ queryKey: ['budget'] });
  qc.invalidateQueries({ queryKey: ['summary'] });
  // Modules derived from the budget (one-way: budget -> these, never the reverse).
  qc.invalidateQueries({ queryKey: ['emergency-fund'] });
  qc.invalidateQueries({ queryKey: ['emergency-fund-coverage'] });
  qc.invalidateQueries({ queryKey: ['savings-goals'] });
  qc.invalidateQueries({ queryKey: ['purchaseLists'] });
};
