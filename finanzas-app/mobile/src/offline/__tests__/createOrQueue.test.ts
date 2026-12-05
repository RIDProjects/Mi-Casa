import AsyncStorage from '@react-native-async-storage/async-storage';
import { AxiosError } from 'axios';
import { createOrQueue } from '../createOrQueue';
import { MAX_OUTBOX_OPS, listOps, resetOutboxForTests } from '../outbox';
import { markOffline, resetConnectivityForTests } from '../connectivity';
import { setSyncRequester } from '../syncTrigger';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const ID = '0b0b6e0e-5a63-4f3a-9f55-3d2f2d6a1c11';
const input = (send: () => Promise<unknown>, over: Record<string, unknown> = {}) => ({
  kind: 'transaction' as const,
  url: '/transactions',
  userId: 'u1',
  body: { id: ID, concepto: 'Taxi' },
  label: 'Taxi',
  detail: '-400',
  send,
  ...over,
});
const networkError = () => new AxiosError('Network Error', 'ERR_NETWORK');
const httpError = (status: number) => new AxiosError('fail', 'ERR_BAD_REQUEST', undefined, {}, { status, data: {}, statusText: '', headers: {}, config: {} as any } as any);

describe('createOrQueue', () => {
  let requested: jest.Mock;
  beforeEach(async () => {
    await AsyncStorage.clear();
    await resetOutboxForTests();
    resetConnectivityForTests();
    requested = jest.fn();
    setSyncRequester(requested);
  });
  afterEach(() => setSyncRequester(null));

  it('sends right away when online and returns what the server answered', async () => {
    const send = jest.fn().mockResolvedValue({ id: ID });
    const res = await createOrQueue(input(send));
    expect(res).toEqual({ queued: false, data: { id: ID } });
    expect(await listOps()).toEqual([]);
  });

  it('queues without trying when it already knows it is offline', async () => {
    markOffline();
    const send = jest.fn();
    const res = await createOrQueue(input(send));
    expect(res).toEqual({ queued: true });
    expect(send).not.toHaveBeenCalled();
    expect(await listOps()).toHaveLength(1);
  });

  it('queues, under the same id, when the request never reaches the server', async () => {
    const send = jest.fn().mockRejectedValue(networkError());
    const res = await createOrQueue(input(send));
    expect(res).toEqual({ queued: true });
    const [op] = await listOps();
    expect(op).toMatchObject({ id: ID, userId: 'u1', kind: 'transaction', url: '/transactions', label: 'Taxi', detail: '-400', status: 'pending' });
    expect(op.body).toEqual({ id: ID, concepto: 'Taxi' });
  });

  it('asks for a send after queueing', async () => {
    markOffline();
    await createOrQueue(input(jest.fn()));
    expect(requested).toHaveBeenCalledTimes(1);
  });

  it('does not queue when the server answers with an error: the user must see it', async () => {
    const send = jest.fn().mockRejectedValue(httpError(400));
    await expect(createOrQueue(input(send))).rejects.toMatchObject({ response: { status: 400 } });
    expect(await listOps()).toEqual([]);
  });

  it('cannot queue without a signed-in user', async () => {
    markOffline();
    await expect(createOrQueue(input(jest.fn(), { userId: undefined }))).rejects.toThrow(/sesión/i);
    expect(await listOps()).toEqual([]);
  });

  it('queueing the same id twice keeps one operation (a double tap)', async () => {
    markOffline();
    await createOrQueue(input(jest.fn()));
    await createOrQueue(input(jest.fn()));
    expect(await listOps()).toHaveLength(1);
  });

  it('tells the user when the phone already holds too many unsent records', async () => {
    markOffline();
    for (let i = 0; i < MAX_OUTBOX_OPS; i += 1) {
      await createOrQueue(input(jest.fn(), { body: { id: `id-${i}`, concepto: 'x' } }));
    }
    await expect(createOrQueue(input(jest.fn(), { body: { id: 'extra', concepto: 'x' } }))).rejects.toThrow(/sin enviar/);
  });

  it('queues without trying, even when online, when it is told something must go first', async () => {
    const send = jest.fn().mockResolvedValue({});
    const res = await createOrQueue(input(send, { forceQueue: true }));
    expect(res).toEqual({ queued: true });
    expect(send).not.toHaveBeenCalled();
    expect(await listOps()).toHaveLength(1);
  });
});
