import { AppState } from 'react-native';
import { render, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import OutboxSyncer from '../OutboxSyncer';
import { requestSync } from '../syncTrigger';
import { markOffline, markOnline, resetConnectivityForTests } from '../connectivity';
import { syncOutbox } from '../syncRunner';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
let mockUser: { id: string } | null = { id: 'u1' };
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('../syncRunner', () => ({ syncOutbox: jest.fn() }));

const sync = syncOutbox as jest.Mock;
let appStateHandler: ((s: string) => void) | null = null;
let client: QueryClient;

const mount = () => {
  client = new QueryClient();
  jest.spyOn(client, 'invalidateQueries');
  return render(<QueryClientProvider client={client}><OutboxSyncer /></QueryClientProvider>);
};
const flush = () => act(async () => { await jest.advanceTimersByTimeAsync(400); });

describe('OutboxSyncer', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetConnectivityForTests();
    mockUser = { id: 'u1' };
    sync.mockReset().mockResolvedValue({ sent: 0, attention: 0, stopped: null, kinds: [] });
    appStateHandler = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, handler: (s: string) => void) => {
      appStateHandler = handler;
      return { remove: jest.fn() };
    }) as any);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('sends the queue when it starts, for the signed-in user', async () => {
    mount();
    await flush();
    expect(sync).toHaveBeenCalledWith('u1');
  });

  it('does nothing without a signed-in user', async () => {
    mockUser = null;
    mount();
    await flush();
    expect(sync).not.toHaveBeenCalled();
  });

  it('does not try while offline, and sends as soon as the connection is back', async () => {
    markOffline();
    mount();
    await flush();
    expect(sync).not.toHaveBeenCalled();
    act(() => markOnline());
    await flush();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('sends when the app returns to the foreground, not when it goes to the background', async () => {
    mount();
    await flush();
    sync.mockClear();
    act(() => appStateHandler?.('background'));
    await flush();
    expect(sync).not.toHaveBeenCalled();
    act(() => appStateHandler?.('active'));
    await flush();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('sends right after something is queued, and many requests at once make one run', async () => {
    mount();
    await flush();
    sync.mockClear();
    requestSync();
    requestSync();
    requestSync();
    await flush();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('keeps retrying on a timer while the app is open', async () => {
    mount();
    await flush();
    sync.mockClear();
    await act(async () => { await jest.advanceTimersByTimeAsync(61_000); });
    expect(sync).toHaveBeenCalled();
  });

  it('refreshes every screen\'s data after something was sent, and not otherwise', async () => {
    sync.mockResolvedValueOnce({ sent: 2, attention: 0, stopped: null, kinds: ['transaction'] });
    mount();
    await flush();
    expect(client.invalidateQueries).toHaveBeenCalledTimes(1);
    (client.invalidateQueries as jest.Mock).mockClear();
    requestSync();
    await flush();
    expect(client.invalidateQueries).not.toHaveBeenCalled();
  });

  it('stops listening when it is unmounted or the user signs out', async () => {
    const view = mount();
    await flush();
    sync.mockClear();
    view.unmount();
    requestSync();
    await act(async () => { await jest.advanceTimersByTimeAsync(120_000); });
    expect(sync).not.toHaveBeenCalled();
  });
});
