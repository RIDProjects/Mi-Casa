import { isModuleVisible, moduleKeyForPath } from '../editions';

describe('editions', () => {
  const cuba = ['dashboard', 'presupuesto', 'transacciones', 'ahorros', 'deudas'];

  it('shows everything when modules is absent (old backend)', () => {
    expect(isModuleVisible('tarjetas', undefined)).toBe(true);
  });

  it('hides keys missing from modules and shows present ones', () => {
    expect(isModuleVisible('tarjetas', cuba)).toBe(false);
    expect(isModuleVisible('deudas', cuba)).toBe(true);
  });

  it('maps pathnames to module keys', () => {
    expect(moduleKeyForPath('/tarjetas')).toBe('tarjetas');
    expect(moduleKeyForPath('/metas')).toBe('ahorros');
    expect(moduleKeyForPath('/analytics')).toBe('reportes');
    expect(moduleKeyForPath('/purchases')).toBe('compras');
    expect(moduleKeyForPath('/configuracion/monedas')).toBeNull();
    expect(moduleKeyForPath('/admin/users')).toBeNull();
  });
});
