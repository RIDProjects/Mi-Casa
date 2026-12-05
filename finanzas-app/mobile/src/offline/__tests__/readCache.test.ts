import AsyncStorage from '@react-native-async-storage/async-storage';
import { saveRead, loadRead, clearReadCache } from '../readCache';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

describe('readCache', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('returns what was saved, with the time it was saved', async () => {
    await saveRead('http://x/api/v1/debts', [{ id: 'd1' }]);
    const hit = await loadRead('http://x/api/v1/debts');
    expect(hit?.data).toEqual([{ id: 'd1' }]);
    expect(typeof hit?.at).toBe('number');
  });

  it('returns null for an unknown key and for corrupted data', async () => {
    expect(await loadRead('http://x/none')).toBeNull();
    await AsyncStorage.setItem('rc:v1:e:bad', '{not json');
    expect(await loadRead('bad')).toBeNull();
  });

  it('keeps only the most recent entries', async () => {
    for (let i = 0; i < 5; i++) await saveRead(`k${i}`, i, { max: 3 });
    expect(await loadRead('k0')).toBeNull();
    expect(await loadRead('k1')).toBeNull();
    expect((await loadRead('k4'))?.data).toBe(4);
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('rc:v1:e:'));
    expect(keys).toHaveLength(3);
  });

  it('saving the same key again replaces it without growing the cache', async () => {
    await saveRead('a', 1, { max: 2 });
    await saveRead('a', 2, { max: 2 });
    await saveRead('b', 3, { max: 2 });
    expect((await loadRead('a'))?.data).toBe(2);
    expect((await loadRead('b'))?.data).toBe(3);
  });

  it('survives concurrent saves', async () => {
    await Promise.all(Array.from({ length: 10 }, (_, i) => saveRead(`c${i}`, i, { max: 50 })));
    for (let i = 0; i < 10; i++) expect((await loadRead(`c${i}`))?.data).toBe(i);
  });

  it('clear removes every cached response and nothing else', async () => {
    await AsyncStorage.setItem('token', 't');
    await saveRead('a', 1);
    await saveRead('b', 2);
    await clearReadCache();
    expect(await loadRead('a')).toBeNull();
    expect(await loadRead('b')).toBeNull();
    expect(await AsyncStorage.getItem('token')).toBe('t');
  });
});
