import AsyncStorage from '@react-native-async-storage/async-storage';
import { MAX_OUTBOX_OPS, enqueue, listOps, removeOp, updateOp, loadOutbox, subscribeOutbox, resetOutboxForTests, opsForUser, getOutboxSnapshot } from '../outbox';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const op = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  userId: 'u1',
  kind: 'transaction' as const,
  url: '/transactions',
  body: { id, concepto: id },
  label: id,
  ...extra,
});

describe('outbox', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await resetOutboxForTests();
  });

  it('keeps operations in the order they were queued, as pending', async () => {
    await enqueue(op('a'));
    await enqueue(op('b'));
    const ops = await listOps();
    expect(ops.map((o) => o.id)).toEqual(['a', 'b']);
    expect(ops.every((o) => o.status === 'pending' && o.attempts === 0 && typeof o.createdAt === 'number')).toBe(true);
  });

  it('queueing the same id twice keeps one operation', async () => {
    await enqueue(op('a', { label: 'first' }));
    await enqueue(op('a', { label: 'second' }));
    const ops = await listOps();
    expect(ops).toHaveLength(1);
    expect(ops[0].label).toBe('first');
  });

  it('survives the app being closed and reopened', async () => {
    await enqueue(op('a'));
    await enqueue(op('b'));
    await resetOutboxForTests({ keepStorage: true });
    await loadOutbox();
    expect((await listOps()).map((o) => o.id)).toEqual(['a', 'b']);
  });

  it('treats an operation left "sending" by a killed app as pending again', async () => {
    await enqueue(op('a'));
    await updateOp('a', { status: 'sending' });
    await resetOutboxForTests({ keepStorage: true });
    await loadOutbox();
    expect((await listOps())[0].status).toBe('pending');
  });

  it('removes and updates operations', async () => {
    await enqueue(op('a'));
    await enqueue(op('b'));
    await updateOp('b', { status: 'attention', error: 'No se pudo' });
    await removeOp('a');
    const ops = await listOps();
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ id: 'b', status: 'attention', error: 'No se pudo' });
  });

  it('only returns the operations of the given user', async () => {
    await enqueue(op('a'));
    await enqueue(op('b', { userId: 'u2' }));
    expect((await opsForUser('u1')).map((o) => o.id)).toEqual(['a']);
    expect((await opsForUser('u2')).map((o) => o.id)).toEqual(['b']);
  });

  it('notifies subscribers on every change and exposes a stable snapshot between changes', async () => {
    await loadOutbox(); // hydrating from disk notifies on its own; isolate it from the changes below
    const listener = jest.fn();
    const unsubscribe = subscribeOutbox(listener);
    await enqueue(op('a'));
    expect(listener).toHaveBeenCalledTimes(1);
    const snap = getOutboxSnapshot();
    expect(getOutboxSnapshot()).toBe(snap);
    await removeOp('a');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getOutboxSnapshot()).not.toBe(snap);
    unsubscribe();
    await enqueue(op('b'));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('tells subscribers when the queue has been read from the phone', async () => {
    await enqueue(op('a'));
    await resetOutboxForTests({ keepStorage: true });
    const listener = jest.fn();
    subscribeOutbox(listener);
    await loadOutbox();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getOutboxSnapshot().map((o) => o.id)).toEqual(['a']);
  });

  it('survives corrupted storage', async () => {
    await AsyncStorage.setItem('ob:v1:ops', '{not json');
    await resetOutboxForTests({ keepStorage: true });
    await loadOutbox();
    expect(await listOps()).toEqual([]);
  });

  it('handles many concurrent enqueues without losing any', async () => {
    await Promise.all(Array.from({ length: 20 }, (_, i) => enqueue(op(`c${i}`))));
    expect(await listOps()).toHaveLength(20);
  });

  describe('limit', () => {
    it('refuses to queue past the limit, with a reason the user can act on', async () => {
      for (let i = 0; i < MAX_OUTBOX_OPS; i += 1) await enqueue(op(`op-${i}`));
      await expect(enqueue(op('one-too-many'))).rejects.toThrow(/sin enviar/);
      expect(await listOps()).toHaveLength(MAX_OUTBOX_OPS);
    });

    it('queueing an id that is already there still works when the queue is full', async () => {
      for (let i = 0; i < MAX_OUTBOX_OPS; i += 1) await enqueue(op(`op-${i}`));
      await expect(enqueue(op('op-3'))).resolves.toMatchObject({ id: 'op-3' });
    });
  });
});
