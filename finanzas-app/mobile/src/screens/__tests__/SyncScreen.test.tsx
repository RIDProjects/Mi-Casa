import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, screen, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SyncScreen from '../SyncScreen';
import { ThemeProvider } from '../../theme/ThemeContext';
import { enqueue, updateOp, listOps, resetOutboxForTests } from '../../offline/outbox';
import { markOffline, resetConnectivityForTests } from '../../offline/connectivity';
import { syncOutbox } from '../../offline/syncRunner';
import { setSyncRequester } from '../../offline/syncTrigger';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
jest.mock('../../offline/syncRunner', () => ({
  ...jest.requireActual('../../offline/syncRunner'),
  syncOutbox: jest.fn(),
}));
const mockSync = syncOutbox as jest.Mock;

const op = (id: string, over: Record<string, unknown> = {}) => ({
  id, userId: 'u1', kind: 'transaction' as const, url: '/transactions', body: { id }, label: `Mov ${id}`, detail: '-400 CUP', ...over,
});

let client: QueryClient;
const renderScreen = async () => {
  client = new QueryClient();
  jest.spyOn(client, 'invalidateQueries');
  const view = render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <SyncScreen />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  await act(async () => {});
  return view;
};

describe('SyncScreen', () => {
  let requested: jest.Mock;
  beforeEach(async () => {
    jest.clearAllMocks();
    await resetOutboxForTests();
    resetConnectivityForTests();
    requested = jest.fn();
    setSyncRequester(requested);
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockSync.mockResolvedValue({ sent: 0, attention: 0, stopped: null, kinds: [] });
  });
  afterEach(() => setSyncRequester(null));

  it('says everything is synced when nothing waits', async () => {
    await renderScreen();
    expect(screen.getByText('Todo está sincronizado')).toBeTruthy();
    expect(screen.queryByText('Sincronizar ahora')).toBeNull();
  });

  it('separates what needs attention from what is just waiting, with the reason', async () => {
    await enqueue(op('a'));
    await enqueue(op('b'));
    await updateOp('b', { status: 'attention', error: 'La comida se registra desde Compra (botón +).' });
    await renderScreen();
    expect(screen.getByText('Requieren atención · 1')).toBeTruthy();
    expect(screen.getByText('Esperando conexión · 1')).toBeTruthy();
    expect(screen.getByText('La comida se registra desde Compra (botón +).')).toBeTruthy();
    expect(screen.getByText('Mov a')).toBeTruthy();
  });

  it('shows only the signed-in user\'s operations', async () => {
    await enqueue(op('a'));
    await enqueue(op('x', { userId: 'someone-else' }));
    await renderScreen();
    expect(screen.getByText('Mov a')).toBeTruthy();
    expect(screen.queryByText('Mov x')).toBeNull();
  });

  it('"Sincronizar ahora" sends the queue, refreshes the screens and reports what was sent', async () => {
    await enqueue(op('a'));
    mockSync.mockResolvedValue({ sent: 1, attention: 0, stopped: null, kinds: ['transaction'] });
    await renderScreen();
    fireEvent.press(screen.getByText('Sincronizar ahora'));
    await waitFor(() => expect(mockSync).toHaveBeenCalledWith('u1'));
    await waitFor(() => expect(client.invalidateQueries).toHaveBeenCalled());
    expect(await screen.findByText('Se enviaron 1 registro.')).toBeTruthy();
  });

  it('explains when it could not reach the server', async () => {
    await enqueue(op('a'));
    mockSync.mockResolvedValue({ sent: 0, attention: 0, stopped: 'network', kinds: [] });
    await renderScreen();
    fireEvent.press(screen.getByText('Sincronizar ahora'));
    expect(await screen.findByText('No hay conexión con el servidor. Se reintentará solo.')).toBeTruthy();
  });

  it('cannot sync now while offline', async () => {
    markOffline();
    await enqueue(op('a'));
    await renderScreen();
    // The screen's own status line plus the app-wide offline banner.
    expect(screen.getAllByText('Sin conexión').length).toBeGreaterThan(0);
    expect(screen.getByText('Se enviará solo cuando vuelva la conexión.')).toBeTruthy();
    fireEvent.press(screen.getByText('Sincronizar ahora'));
    expect(mockSync).not.toHaveBeenCalled();
  });

  it('"Reintentar" puts a refused item back in the queue and asks for a send', async () => {
    await enqueue(op('b'));
    await updateOp('b', { status: 'attention', error: 'No válido' });
    await renderScreen();
    fireEvent.press(screen.getByLabelText('Reintentar Mov b'));
    await waitFor(async () => expect((await listOps())[0].status).toBe('pending'));
    expect(requested).toHaveBeenCalled();
  });

  it('"Descartar" asks first and then removes the item for good', async () => {
    await enqueue(op('b'));
    await updateOp('b', { status: 'attention', error: 'No válido' });
    await renderScreen();
    fireEvent.press(screen.getByLabelText('Descartar Mov b'));
    expect(Alert.alert).toHaveBeenCalledWith('Descartar registro', expect.stringContaining('Mov b'), expect.any(Array));
    expect(await listOps()).toHaveLength(1);
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await act(async () => buttons.find((b) => b.text === 'Descartar')!.onPress!());
    expect(await listOps()).toEqual([]);
  });
});
