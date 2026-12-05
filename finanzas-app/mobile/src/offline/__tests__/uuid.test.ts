import { newId } from '../uuid';

describe('newId', () => {
  it('produces RFC 4122 version 4 UUIDs the server accepts', () => {
    for (let i = 0; i < 50; i++) {
      expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });

  it('does not repeat', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => newId()));
    expect(ids.size).toBe(2000);
  });

  it('still works when the platform has no crypto', () => {
    const original = (globalThis as any).crypto;
    (globalThis as any).crypto = undefined;
    try {
      expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/);
    } finally {
      (globalThis as any).crypto = original;
    }
  });
});
