/** Module keys served by the backend in `user.modules` (edition by country). */
export const ROUTE_MODULE_KEYS: Record<string, string> = {
  '/dashboard': 'dashboard',
  '/presupuesto': 'presupuesto',
  '/transacciones': 'transacciones',
  '/vencimientos': 'vencimientos',
  '/metas': 'ahorros',
  '/emergency-fund': 'fondo-emergencia',
  '/inversiones': 'inversiones',
  '/patrimonio': 'patrimonio',
  '/debts': 'deudas',
  '/creditos': 'creditos',
  '/cuotas': 'cuotas',
  '/payoff': 'payoff',
  '/simulador': 'simulador',
  '/tarjetas': 'tarjetas',
  '/purchases': 'compras',
  '/registro-gastos': 'registro-gastos',
  '/analytics': 'reportes',
  '/notificaciones': 'notificaciones',
};

/** A module is visible unless `modules` is present and lacks its key (old backend => show all). */
export function isModuleVisible(key: string | undefined, modules?: string[] | null): boolean {
  if (!key || !Array.isArray(modules)) return true;
  return modules.includes(key);
}

export function moduleKeyForPath(pathname: string): string | null {
  const root = '/' + pathname.split('/')[1];
  return ROUTE_MODULE_KEYS[root] ?? null;
}
