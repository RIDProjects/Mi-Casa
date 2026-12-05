import {
  getConnectivity,
  markOffline,
  markOnline,
  subscribeConnectivity,
  isNetworkError,
  healthUrl,
  probeNow,
  recheckConnectivity,
  resetConnectivityForTests,
} from '../connectivity';

describe('connectivity', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetConnectivityForTests();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('starts online and records when it last saw the server', () => {
    expect(getConnectivity().online).toBe(true);
    markOnline();
    expect(getConnectivity().lastOnlineAt).not.toBeNull();
  });

  it('notifies once when going offline and once when coming back', () => {
    const listener = jest.fn();
    subscribeConnectivity(listener);
    markOffline();
    markOffline();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getConnectivity().online).toBe(false);
    markOnline();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getConnectivity().online).toBe(true);
  });

  it('does not notify for successful requests while already online', () => {
    const listener = jest.fn();
    subscribeConnectivity(listener);
    markOnline();
    markOnline();
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps the last time it was online when it goes offline', () => {
    markOnline();
    const at = getConnectivity().lastOnlineAt;
    markOffline();
    expect(getConnectivity().lastOnlineAt).toBe(at);
  });

  it('probes the server while offline and comes back online when it answers', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValue({ ok: true });
    (globalThis as any).fetch = fetchMock;
    markOffline();
    await jest.advanceTimersByTimeAsync(15_000);
    expect(getConnectivity().online).toBe(false); // first probe answered with an error status
    await jest.advanceTimersByTimeAsync(15_000);
    expect(getConnectivity().online).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2); // stops probing once online
  });

  it('treats a failing probe (no network) as still offline', async () => {
    (globalThis as any).fetch = jest.fn().mockRejectedValue(new Error('Network request failed'));
    markOffline();
    expect(await probeNow()).toBe(false);
    expect(getConnectivity().online).toBe(false);
  });

  it('probeNow brings it back online right away when the server answers', async () => {
    (globalThis as any).fetch = jest.fn().mockResolvedValue({ ok: true });
    markOffline();
    expect(await probeNow()).toBe(true);
    expect(getConnectivity().online).toBe(true);
  });

  it('recheck does nothing while online, and probes when offline', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    (globalThis as any).fetch = fetchMock;
    await recheckConnectivity();
    expect(fetchMock).not.toHaveBeenCalled();
    markOffline();
    await recheckConnectivity();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getConnectivity().online).toBe(true);
  });

  it('builds the health URL from the API base URL', () => {
    expect(healthUrl('http://10.0.2.2:3001/api/v1')).toBe('http://10.0.2.2:3001/health');
    expect(healthUrl('https://backend-production-0d37.up.railway.app/api/v1/')).toBe('https://backend-production-0d37.up.railway.app/health');
  });

  it('recognises network errors but not server answers', () => {
    expect(isNetworkError({ isAxiosError: true, code: 'ERR_NETWORK', message: 'Network Error' })).toBe(true);
    expect(isNetworkError({ isAxiosError: true, code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded' })).toBe(true);
    expect(isNetworkError({ isAxiosError: true, message: 'Network Error' })).toBe(true);
    expect(isNetworkError({ isAxiosError: true, response: { status: 500 } })).toBe(false);
    expect(isNetworkError({ isAxiosError: true, response: { status: 401 } })).toBe(false);
    expect(isNetworkError(new Error('boom'))).toBe(false);
  });
});
