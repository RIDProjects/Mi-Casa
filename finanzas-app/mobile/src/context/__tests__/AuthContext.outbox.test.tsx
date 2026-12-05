import { Text } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthProvider, useAuth } from '../AuthContext';
import { registerUnauthorizedHandler } from '../../services/apiClient';
import { enqueue, listOps, opsForUser, resetOutboxForTests } from '../../offline/outbox';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../services/apiClient', () => ({
  __esModule: true,
  default: { post: jest.fn(), put: jest.fn(), patch: jest.fn(), get: jest.fn().mockResolvedValue({ data: {} }) },
  registerUnauthorizedHandler: jest.fn(),
}));

let auth: ReturnType<typeof useAuth>;
function Probe() {
  auth = useAuth();
  return <Text>probe</Text>;
}

const op = (id: string, userId: string) => ({
  id, userId, kind: 'transaction' as const, url: '/transactions', body: { id }, label: id,
});

describe('the queue survives leaving the session', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await resetOutboxForTests();
    jest.clearAllMocks();
  });

  const mountSignedIn = async () => {
    await AsyncStorage.multiSet([['token', 't'], ['user', JSON.stringify({ id: 'u1', name: 'Ana' })]]);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <Probe />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await act(async () => {});
  };

  it('logging out keeps what is waiting to be sent', async () => {
    await mountSignedIn();
    await enqueue(op('a', 'u1'));
    await act(async () => {
      await auth.logout();
    });
    expect((await listOps()).map((o) => o.id)).toEqual(['a']);
    expect(await AsyncStorage.getItem('token')).toBeNull();
  });

  it('an expired session (401) keeps what is waiting too', async () => {
    await mountSignedIn();
    await enqueue(op('a', 'u1'));
    const handler = (registerUnauthorizedHandler as jest.Mock).mock.calls.pop()![0] as () => Promise<void>;
    await act(async () => {
      await handler();
    });
    expect((await listOps()).map((o) => o.id)).toEqual(['a']);
  });

  it('what one account queued is never offered to another', async () => {
    await enqueue(op('a', 'u1'));
    await enqueue(op('b', 'u2'));
    expect((await opsForUser('u2')).map((o) => o.id)).toEqual(['b']);
  });
});
