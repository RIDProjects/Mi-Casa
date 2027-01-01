import { formatAgo, formatSavedOn } from '../format';

describe('formatAgo', () => {
  const now = new Date(2026, 11, 4, 12, 0, 0).getTime();
  const ago = (ms: number) => formatAgo(now - ms, now);

  it('says a few seconds for under a minute', () => {
    expect(ago(5_000)).toBe('hace unos segundos');
    expect(ago(59_000)).toBe('hace unos segundos');
  });
  it('uses minutes under an hour', () => {
    expect(ago(60_000)).toBe('hace 1 min');
    expect(ago(25 * 60_000)).toBe('hace 25 min');
  });
  it('uses hours under a day', () => {
    expect(ago(60 * 60_000)).toBe('hace 1 h');
    expect(ago(5 * 3_600_000 + 20 * 60_000)).toBe('hace 5 h');
  });
  it('uses days after that', () => {
    expect(ago(24 * 3_600_000)).toBe('hace 1 d');
    expect(ago(3 * 24 * 3_600_000)).toBe('hace 3 d');
  });
  it('never shows a negative time', () => {
    expect(formatAgo(now + 5_000, now)).toBe('hace unos segundos');
  });
});

describe('formatSavedOn', () => {
  it('uses the Havana calendar day, not the device or UTC day', () => {
    // 2026-10-31 23:00 Havana (UTC-4) is already 1 Nov in UTC.
    expect(formatSavedOn(new Date('2026-11-01T03:00:00Z').getTime())).toBe('Datos guardados el 31/10/2026');
    // 2026-11-01 00:30 Havana is still 1 Nov in Havana (UTC-4, DST ends at 01:00).
    expect(formatSavedOn(new Date('2026-11-01T04:30:00Z').getTime())).toBe('Datos guardados el 01/11/2026');
  });
});
