import { formatAgo } from '../format';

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
