/** Module keys of the backend contract (edition by country). */
export const MODULE_KEYS = [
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
] as const;

export type ModuleKey = (typeof MODULE_KEYS)[number];

/** True when the module is enabled. If `modules` is absent (old backend) everything is shown. */
export function hasModule(user: { modules?: string[] } | null | undefined, key: ModuleKey): boolean {
  if (!user || !Array.isArray(user.modules)) return true;
  return user.modules.includes(key);
}

export const COUNTRY_OPTIONS: { code: string | null; label: string }[] = [
  { code: 'CU', label: 'Cuba' },
  { code: 'ES', label: 'España' },
  { code: 'US', label: 'Estados Unidos' },
  { code: 'MX', label: 'México' },
  { code: null, label: 'Otro país' },
];

export function countryName(code: string | null | undefined): string | null {
  if (!code) return null;
  return COUNTRY_OPTIONS.find((o) => o.code === code)?.label ?? code;
}
