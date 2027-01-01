import AsyncStorage from '@react-native-async-storage/async-storage';
import { AxiosError } from 'axios';
import apiClient, { registerUnauthorizedHandler } from '../../services/apiClient';
import { getConnectivity, markOffline, resetConnectivityForTests } from '../connectivity';
import { loadRead, saveRead } from '../readCache';
import { getServedCacheAt, resetServedCacheForTests } from '../servedCache';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const ok = (config: any, data: any) => ({ data, status: 200, statusText: 'OK', headers: {}, config, request: {} });
const networkError = (config: any) => new AxiosError('Network Error', 'ERR_NETWORK', config);
const serverError = (config: any, status: number) =>
  new AxiosError('fail', 'ERR_BAD_RESPONSE', config, {}, { status, data: {}, statusText: '', headers: {}, config } as any);

describe('apiClient offline behaviour', () => {
  let adapter: jest.Mock;
  beforeEach(async () => {
    await AsyncStorage.clear();
    resetConnectivityForTests();
    adapter = jest.fn();
    apiClient.defaults.adapter = adapter as any;
  });

  it('remembers every successful GET and marks the app online', async () => {
    adapter.mockImplementation(async (config) => ok(config, [{ id: 'd1' }]));
    const res = await apiClient.get('/debts');
    expect(res.data).toEqual([{ id: 'd1' }]);
    await new Promise((r) => setTimeout(r, 0));
    const hit = await loadRead(apiClient.getUri({ url: '/debts', method: 'get' } as any));
    expect(hit?.data).toEqual([{ id: 'd1' }]);
    expect(getConnectivity().online).toBe(true);
  });

  it('answers a GET with the last saved data when the network fails, and marks the app offline', async () => {
    adapter.mockImplementationOnce(async (config) => ok(config, { total: 5 }));
    await apiClient.get('/summary');
    await new Promise((r) => setTimeout(r, 0));
    adapter.mockImplementationOnce(async (config) => {
      throw networkError(config);
    });
    const res = await apiClient.get('/summary');
    expect(res.data).toEqual({ total: 5 });
    expect(getConnectivity().online).toBe(false);
  });

  it('rejects a GET that fails on the network when there is nothing saved', async () => {
    adapter.mockImplementation(async (config) => {
      throw networkError(config);
    });
    await expect(apiClient.get('/never-seen')).rejects.toMatchObject({ code: 'ERR_NETWORK' });
    expect(getConnectivity().online).toBe(false);
  });

  it('does not hide server errors behind saved data', async () => {
    await saveRead(apiClient.getUri({ url: '/debts', method: 'get' } as any), [{ id: 'old' }]);
    adapter.mockImplementation(async (config) => {
      throw serverError(config, 500);
    });
    await expect(apiClient.get('/debts')).rejects.toMatchObject({ response: { status: 500 } });
    expect(getConnectivity().online).toBe(true);
  });

  it('while offline, serves saved data without calling the network', async () => {
    await saveRead(apiClient.getUri({ url: '/budget', method: 'get' } as any), { id: 'b1' });
    markOffline();
    const res = await apiClient.get('/budget');
    expect(res.data).toEqual({ id: 'b1' });
    expect(adapter).not.toHaveBeenCalled();
  });

  it('while offline and nothing saved, still tries the network with a short timeout', async () => {
    markOffline();
    adapter.mockImplementation(async (config) => {
      throw networkError(config);
    });
    await expect(apiClient.get('/unknown')).rejects.toBeTruthy();
    expect(adapter.mock.calls[0][0].timeout).toBeLessThanOrEqual(5000);
  });

  it('keys the saved data by query parameters', async () => {
    adapter.mockImplementation(async (config) => ok(config, { month: config.params.mes }));
    await apiClient.get('/household-expenses', { params: { mes: '2026-11' } });
    await apiClient.get('/household-expenses', { params: { mes: '2026-12' } });
    await new Promise((r) => setTimeout(r, 0));
    adapter.mockImplementation(async (config) => {
      throw networkError(config);
    });
    const nov = await apiClient.get('/household-expenses', { params: { mes: '2026-11' } });
    expect(nov.data).toEqual({ month: '2026-11' });
  });

  it('never saves or replays writes or authentication calls', async () => {
    adapter.mockImplementation(async (config) => ok(config, { id: 'x' }));
    await apiClient.post('/transactions', { a: 1 });
    await apiClient.get('/auth/me');
    await new Promise((r) => setTimeout(r, 0));
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('rc:v1:e:'));
    expect(keys).toHaveLength(0);
    adapter.mockImplementation(async (config) => {
      throw networkError(config);
    });
    await expect(apiClient.post('/transactions', { a: 1 })).rejects.toMatchObject({ code: 'ERR_NETWORK' });
    await expect(apiClient.get('/auth/me')).rejects.toMatchObject({ code: 'ERR_NETWORK' });
  });

  it('still logs out on 401 and then forgets the saved data of that session', async () => {
    const onUnauthorized = jest.fn();
    registerUnauthorizedHandler(onUnauthorized);
    await AsyncStorage.setItem('token', 'jwt');
    await saveRead('some-key', 1);
    adapter.mockImplementation(async (config) => {
      throw serverError(config, 401);
    });
    await expect(apiClient.get('/debts')).rejects.toBeTruthy();
    expect(onUnauthorized).toHaveBeenCalled();
    expect(await AsyncStorage.getItem('token')).toBeNull();
    expect(await loadRead('some-key')).toBeNull();
  });
});

// 2026-10-31 23:00 Havana (UTC-4) is already 1 Nov in UTC; 2026-11-01 10:00 Havana (UTC-5).
const OCT_31_23_HAVANA = new Date('2026-11-01T03:00:00Z');
const NOV_1_10_HAVANA = new Date('2026-11-01T15:00:00Z');

describe('apiClient cached data across Havana months (S12)', () => {
  let adapter: jest.Mock;
  const col = (config: any, data: any) => ({ data, status: 200, statusText: 'OK', headers: {}, config, request: {} });
  const netErr = (config: any) => new AxiosError('Network Error', 'ERR_NETWORK', config);

  beforeEach(async () => {
    await AsyncStorage.clear();
    resetConnectivityForTests();
    resetServedCacheForTests();
    adapter = jest.fn();
    apiClient.defaults.adapter = adapter as any;
  });

  afterEach(() => {
    resetConnectivityForTests();
    resetServedCacheForTests();
    jest.useRealTimers();
  });

  const saveCached = async (url: string, data: unknown, savedOn: Date): Promise<number> => {
    jest.useFakeTimers();
    jest.setSystemTime(savedOn);
    const key = apiClient.getUri({ url, method: 'get' } as any);
    await saveRead(key, data);
    return (await loadRead(key))!.at;
  };

  it('serves a cached response from the same Havana month and exposes its saved time', async () => {
    await saveCached('/summary', { total: 5 }, new Date('2026-11-05T15:00:00Z'));
    const key = apiClient.getUri({ url: '/summary', method: 'get' } as any);
    const savedAt = (await loadRead(key))!.at;
    jest.setSystemTime(new Date('2026-11-05T18:00:00Z'));
    markOffline();

    const res = await apiClient.get('/summary');
    expect(res.data).toEqual({ total: 5 });
    expect(getServedCacheAt()).toBe(savedAt);
    expect(adapter).not.toHaveBeenCalled();
  });

  it.each(['/summary', '/budget'])('does not serve last Havana month cache for %s as current data', async (url) => {
    await saveCached(url, { total: 999 }, OCT_31_23_HAVANA);
    jest.setSystemTime(NOV_1_10_HAVANA);
    markOffline();
    adapter.mockImplementation(async (config) => {
      throw netErr(config);
    });

    await expect(apiClient.get(url)).rejects.toMatchObject({ code: 'ERR_NETWORK' });
    expect(getServedCacheAt()).toBeNull();
  });

  it.each(['/net-worth', '/emergency-fund/coverage', '/purchases/lists'])(
    'serves last Havana month cache for %s and records when it was saved',
    async (url) => {
      const savedAt = await saveCached(url, { total: 100 }, OCT_31_23_HAVANA);
      jest.setSystemTime(NOV_1_10_HAVANA);
      markOffline();

      const res = await apiClient.get(url);
      expect(res.data).toEqual({ total: 100 });
      expect(getServedCacheAt()).toBe(savedAt);
      expect(adapter).not.toHaveBeenCalled();
    },
  );

  it('does not fall back to last month cache of /summary when the network fails', async () => {
    await saveCached('/summary', { total: 999 }, OCT_31_23_HAVANA);
    jest.setSystemTime(NOV_1_10_HAVANA);
    adapter.mockImplementation(async (config) => {
      throw netErr(config);
    });

    await expect(apiClient.get('/summary')).rejects.toMatchObject({ code: 'ERR_NETWORK' });
    expect(getServedCacheAt()).toBeNull();
  });

  it('forgets the saved time once fresh server data arrives', async () => {
    await saveCached('/net-worth', { total: 100 }, OCT_31_23_HAVANA);
    jest.setSystemTime(NOV_1_10_HAVANA);
    markOffline();
    adapter.mockImplementation(async (config) => {
      throw netErr(config);
    });
    await apiClient.get('/net-worth');
    expect(getServedCacheAt()).not.toBeNull();

    resetConnectivityForTests();
    adapter.mockImplementation(async (config) => col(config, { total: 200 }));
    const res = await apiClient.get('/net-worth');
    expect(res.data).toEqual({ total: 200 });
    expect(getServedCacheAt()).toBeNull();
  });
});
