import AsyncStorage from '@react-native-async-storage/async-storage';
import { AxiosError } from 'axios';
import apiClient from '../../services/apiClient';
import { enqueue, listOps, resetOutboxForTests, updateOp } from '../outbox';
import { syncOutbox, retryOp, discardOp, serverMessage } from '../syncRunner';
import { resetConnectivityForTests } from '../connectivity';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../services/apiClient', () => ({ __esModule: true, default: { post: jest.fn() }, registerUnauthorizedHandler: jest.fn() }));

const post = apiClient.post as jest.Mock;
const USER = 'u1';
const op = (id: string, extra: Record<string, unknown> = {}) => ({
  id, userId: USER, kind: 'transaction' as const, url: '/transactions', body: { id, concepto: id }, label: id, ...extra,
});
const networkError = () => new AxiosError('Network Error', 'ERR_NETWORK');
const httpError = (status: number, data: unknown) =>
  new AxiosError('fail', 'ERR_BAD_REQUEST', undefined, {}, { status, data, statusText: '', headers: {}, config: {} as any } as any);

describe('syncOutbox', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await resetOutboxForTests();
    resetConnectivityForTests();
    post.mockReset();
  });

  it('sends the queued operations in order and removes each one that went through', async () => {
    post.mockResolvedValue({ data: {} });
    await enqueue(op('a'));
    await enqueue(op('b', { url: '/household-expenses', kind: 'household-expense' }));
    const res = await syncOutbox(USER);
    expect(post.mock.calls.map((c) => c[0])).toEqual(['/transactions', '/household-expenses']);
    expect(post.mock.calls[0][1]).toEqual({ id: 'a', concepto: 'a' });
    expect(res).toMatchObject({ sent: 2, attention: 0, stopped: null });
    expect(await listOps()).toEqual([]);
  });

  it('a lost connection stops the run and keeps everything left in the queue, untouched', async () => {
    post.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(networkError());
    await enqueue(op('a'));
    await enqueue(op('b'));
    await enqueue(op('c'));
    const res = await syncOutbox(USER);
    expect(res).toMatchObject({ sent: 1, attention: 0, stopped: 'network' });
    expect(post).toHaveBeenCalledTimes(2);
    const left = await listOps();
    expect(left.map((o) => [o.id, o.status])).toEqual([['b', 'pending'], ['c', 'pending']]);
    expect(left[0].error).toBeUndefined();
  });

  it('a rejected operation needs attention with the server reason, and the rest keep going', async () => {
    post
      .mockRejectedValueOnce(httpError(400, { message: { message: 'La comida se registra desde Compra (botón +).', error: 'Bad Request' } }))
      .mockResolvedValueOnce({ data: {} });
    await enqueue(op('a'));
    await enqueue(op('b'));
    const res = await syncOutbox(USER);
    expect(res).toMatchObject({ sent: 1, attention: 1, stopped: null });
    const left = await listOps();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ id: 'a', status: 'attention', error: 'La comida se registra desde Compra (botón +).' });
  });

  it.each([[403], [404], [409], [422]])('a %s answer needs attention too', async (status) => {
    post.mockRejectedValueOnce(httpError(status, { message: 'No permitido' }));
    await enqueue(op('a'));
    expect(await syncOutbox(USER)).toMatchObject({ attention: 1 });
    expect((await listOps())[0]).toMatchObject({ status: 'attention', error: 'No permitido' });
  });

  it('a server failure (5xx) stops the run and keeps the operation pending, counting the attempt', async () => {
    post.mockRejectedValueOnce(httpError(503, { message: 'unavailable' }));
    await enqueue(op('a'));
    await enqueue(op('b'));
    const res = await syncOutbox(USER);
    expect(res).toMatchObject({ sent: 0, stopped: 'server' });
    const left = await listOps();
    expect(left.map((o) => o.status)).toEqual(['pending', 'pending']);
    expect(left[0].attempts).toBe(1);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('after 5 failed attempts a server failure needs attention instead of retrying forever', async () => {
    await enqueue(op('a'));
    await updateOp('a', { attempts: 4 });
    post.mockRejectedValueOnce(httpError(500, { message: 'boom' }));
    await syncOutbox(USER);
    expect((await listOps())[0].status).toBe('attention');
  });

  it('an expired session (401) stops the run without blaming the operation', async () => {
    post.mockRejectedValueOnce(httpError(401, { message: 'Unauthorized' }));
    await enqueue(op('a'));
    const res = await syncOutbox(USER);
    expect(res).toMatchObject({ sent: 0, attention: 0, stopped: 'auth' });
    expect((await listOps())[0]).toMatchObject({ status: 'pending', attempts: 0 });
  });

  it('skips operations that need attention and only sends the current user\'s', async () => {
    post.mockResolvedValue({ data: {} });
    await enqueue(op('a'));
    await updateOp('a', { status: 'attention', error: 'x' });
    await enqueue(op('b', { userId: 'someone-else' }));
    await enqueue(op('c'));
    const res = await syncOutbox(USER);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toMatchObject({ id: 'c' });
    expect(res.sent).toBe(1);
    expect((await listOps()).map((o) => o.id).sort()).toEqual(['a', 'b']);
  });

  it('retries an operation that a killed app left "sending" (the server ignores a repeated id)', async () => {
    post.mockResolvedValue({ data: {} });
    await enqueue(op('a'));
    await updateOp('a', { status: 'sending' });
    await resetOutboxForTests({ keepStorage: true });
    expect(await syncOutbox(USER)).toMatchObject({ sent: 1 });
  });

  it('two runs at once send each operation once', async () => {
    let release: (v: unknown) => void = () => {};
    post.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    await enqueue(op('a'));
    const first = syncOutbox(USER);
    await new Promise((r) => setTimeout(r, 0));
    const second = await syncOutbox(USER);
    expect(second).toMatchObject({ sent: 0, stopped: 'busy' });
    release({ data: {} });
    expect(await first).toMatchObject({ sent: 1 });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('tells the caller which kinds were sent, so it can refresh those screens', async () => {
    post.mockResolvedValue({ data: {} });
    await enqueue(op('a'));
    await enqueue(op('b', { kind: 'purchase-item', url: '/purchases/lists/l1/items' }));
    const res = await syncOutbox(USER);
    expect(res.kinds.sort()).toEqual(['purchase-item', 'transaction']);
  });

  it('does nothing and sends nothing when the queue is empty', async () => {
    expect(await syncOutbox(USER)).toMatchObject({ sent: 0, attention: 0, stopped: null });
    expect(post).not.toHaveBeenCalled();
  });

  it('retryOp puts an operation that needed attention back in the queue', async () => {
    await enqueue(op('a'));
    await updateOp('a', { status: 'attention', error: 'x', attempts: 5 });
    await retryOp('a');
    expect((await listOps())[0]).toMatchObject({ status: 'pending', attempts: 0 });
    expect((await listOps())[0].error).toBeUndefined();
  });

  it('discardOp removes an operation', async () => {
    await enqueue(op('a'));
    await discardOp('a');
    expect(await listOps()).toEqual([]);
  });

  describe('serverMessage', () => {
    it('reads the message wherever Nest put it', () => {
      expect(serverMessage(httpError(400, { message: 'plain' }))).toBe('plain');
      expect(serverMessage(httpError(400, { message: ['a', 'b'] }))).toBe('a, b');
      expect(serverMessage(httpError(400, { message: { message: 'nested', error: 'Bad Request' } }))).toBe('nested');
      expect(serverMessage(httpError(400, {}))).toBe('El servidor no aceptó este registro.');
      expect(serverMessage(new Error('boom'))).toBe('El servidor no aceptó este registro.');
    });
  });
});
