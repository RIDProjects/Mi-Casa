/**
 * Country-based editions. The backend always answers every endpoint; this map
 * only tells clients which modules to show. Unrelated to role-permissions.ts.
 */
export type Edition = 'cuba' | 'international';

export const ALL_MODULES: readonly string[] = [
  'dashboard',
  'presupuesto',
  'transacciones',
  'vencimientos',
  'ahorros',
  'fondo-emergencia',
  'inversiones',
  'patrimonio',
  'deudas',
  'creditos',
  'cuotas',
  'payoff',
  'simulador',
  'tarjetas',
  'compras',
  'registro-gastos',
  'reportes',
  'notificaciones',
];

export const CUBA_MODULES: readonly string[] = [
  'dashboard',
  'presupuesto',
  'transacciones',
  'ahorros',
  'fondo-emergencia',
  'patrimonio',
  'deudas',
  'compras',
  'registro-gastos',
  'notificaciones',
];

export function editionForCountry(country?: string | null): Edition {
  return country === 'CU' ? 'cuba' : 'international';
}

export function modulesForCountry(country?: string | null): string[] {
  return [...(editionForCountry(country) === 'cuba' ? CUBA_MODULES : ALL_MODULES)];
}
