import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Operations the user made without a connection, waiting to be sent. Kept on the phone (AsyncStorage) so
 * they survive the app being closed, and applied to the server in the order they were made.
 */
export type OpKind =
  | 'transaction'
  | 'household-expense'
  | 'purchase-item'
  | 'debt'
  | 'debt-payment'
  | 'savings-goal'
  | 'credit-card'
  | 'cuota'
  | 'budget-income'
  | 'budget-category'
  | 'budget-expense'
  | 'purchase-list';
/** pending: waiting · sending: being sent now · attention: the server refused it and the user must decide. */
export type OpStatus = 'pending' | 'sending' | 'attention';

export interface OutboxOp {
  /** The client-generated id of the row being created; also the operation's key. */
  id: string;
  /** Whose operation it is: another account signing in on the same phone must never send it. */
  userId: string;
  kind: OpKind;
  /** Endpoint to POST to, e.g. /transactions. */
  url: string;
  body: Record<string, unknown>;
  /** Short text for the queue screen, e.g. "Medicina Ana". */
  label: string;
  detail?: string;
  createdAt: number;
  attempts: number;
  status: OpStatus;
  /** Why it needs attention. */
  error?: string;
}

export type NewOp = Pick<OutboxOp, 'id' | 'userId' | 'kind' | 'url' | 'body' | 'label'> & { detail?: string };

const STORAGE_KEY = 'ob:v1:ops';

let ops: OutboxOp[] = [];
let snapshot: readonly OutboxOp[] = [];
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();

// Every change rewrites the whole list; run them one at a time so concurrent changes cannot overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
};

const isOp = (value: any): value is OutboxOp =>
  !!value && typeof value.id === 'string' && typeof value.url === 'string' && typeof value.userId === 'string';

function publish(): void {
  snapshot = ops.slice();
  listeners.forEach((listener) => listener());
}

async function persist(): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(ops));
}

/** Reads the queue from the phone once. An operation left "sending" by a killed app goes back to pending. */
export function loadOutbox(): Promise<void> {
  if (!loaded) {
    loaded = (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        ops = (Array.isArray(parsed) ? parsed : []).filter(isOp).map((op) => (op.status === 'sending' ? { ...op, status: 'pending' as const } : op));
      } catch {
        ops = [];
      }
      snapshot = ops.slice();
      listeners.forEach((listener) => listener());
    })();
  }
  return loaded;
}

export async function listOps(): Promise<OutboxOp[]> {
  await loadOutbox();
  return ops.slice();
}

export async function opsForUser(userId: string): Promise<OutboxOp[]> {
  return (await listOps()).filter((op) => op.userId === userId);
}

/** Most records the phone keeps unsent: past it the user is asked to connect first, never silently dropped. */
export const MAX_OUTBOX_OPS = 200;

/** Adds an operation at the end of the queue. Queueing an id that is already there changes nothing. */
export function enqueue(op: NewOp): Promise<OutboxOp> {
  return serial(async () => {
    await loadOutbox();
    const existing = ops.find((o) => o.id === op.id);
    if (existing) return existing;
    if (ops.length >= MAX_OUTBOX_OPS) {
      throw new Error(
        `Hay demasiados registros sin enviar en el teléfono (${MAX_OUTBOX_OPS}). Conéctate para enviarlos antes de guardar más.`,
      );
    }
    const created: OutboxOp = { ...op, createdAt: Date.now(), attempts: 0, status: 'pending' };
    ops = [...ops, created];
    await persist();
    publish();
    return created;
  });
}

export function updateOp(id: string, patch: Partial<Omit<OutboxOp, 'id'>>): Promise<void> {
  return serial(async () => {
    await loadOutbox();
    if (!ops.some((o) => o.id === id)) return;
    ops = ops.map((o) => (o.id === id ? { ...o, ...patch } : o));
    await persist();
    publish();
  });
}

export function removeOp(id: string): Promise<void> {
  return serial(async () => {
    await loadOutbox();
    if (!ops.some((o) => o.id === id)) return;
    ops = ops.filter((o) => o.id !== id);
    await persist();
    publish();
  });
}

export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The current queue; the same array until something changes (what useSyncExternalStore needs). */
export const getOutboxSnapshot = (): readonly OutboxOp[] => snapshot;

export function useOutbox(): readonly OutboxOp[] {
  return useSyncExternalStore(subscribeOutbox, getOutboxSnapshot, getOutboxSnapshot);
}

export async function resetOutboxForTests(options: { keepStorage?: boolean } = {}): Promise<void> {
  await queue;
  ops = [];
  snapshot = [];
  loaded = null;
  listeners.clear();
  if (!options.keepStorage) await AsyncStorage.removeItem(STORAGE_KEY);
}
