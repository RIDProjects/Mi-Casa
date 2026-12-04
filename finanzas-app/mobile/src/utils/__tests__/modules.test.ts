import { hasModule, MODULE_KEYS } from '../modules';

describe('hasModule', () => {
  it('is true when modules is absent (old backend)', () => {
    expect(hasModule({}, 'tarjetas')).toBe(true);
    expect(hasModule(null, 'tarjetas')).toBe(true);
  });
  it('checks membership when modules is present', () => {
    const user = { modules: ['deudas'] };
    expect(hasModule(user, 'deudas')).toBe(true);
    expect(hasModule(user, 'tarjetas')).toBe(false);
  });
  it('lists the contract keys', () => {
    expect(MODULE_KEYS).toContain('fondo-emergencia');
    expect(MODULE_KEYS.length).toBe(18);
  });
});
