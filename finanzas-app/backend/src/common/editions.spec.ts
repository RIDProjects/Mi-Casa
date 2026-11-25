import { ALL_MODULES, CUBA_MODULES, editionForCountry, modulesForCountry } from './editions';

describe('editions', () => {
  it('defines the 18 module keys', () => {
    expect(ALL_MODULES).toHaveLength(18);
  });

  it('CU gets the cuba edition and its reduced module list', () => {
    expect(editionForCountry('CU')).toBe('cuba');
    expect(modulesForCountry('CU')).toEqual(CUBA_MODULES);
    for (const hidden of ['tarjetas', 'cuotas', 'creditos', 'inversiones', 'reportes', 'simulador', 'payoff', 'vencimientos']) {
      expect(modulesForCountry('CU')).not.toContain(hidden);
    }
    expect(modulesForCountry('CU')).toHaveLength(10);
  });

  it('other countries get international with every module', () => {
    expect(editionForCountry('US')).toBe('international');
    expect(modulesForCountry('US')).toEqual(ALL_MODULES);
  });

  it('null/undefined country keeps the previous behavior (all modules)', () => {
    expect(editionForCountry(null)).toBe('international');
    expect(editionForCountry(undefined)).toBe('international');
    expect(modulesForCountry(null)).toEqual(ALL_MODULES);
    expect(modulesForCountry(undefined)).toEqual(ALL_MODULES);
  });

  it('returns copies so callers cannot mutate the source lists', () => {
    modulesForCountry('CU').push('x');
    expect(modulesForCountry('CU')).not.toContain('x');
  });
});
