import apiClient from '../services/apiClient';
import { isNetworkError } from './connectivity';
import { loadOutbox, opsForUser, removeOp, updateOp, OpKind } from './outbox';

/** Why a run ended early: network lost, server failing, session expired, or another run already in progress. */
export type StopReason = 'network' | 'server' | 'auth' | 'busy';

export interface SyncResult {
  sent: number;
  /** Operations the server refused during this run. */
  attention: number;
  stopped: StopReason | null;
  /** Which kinds of record were sent, so the caller can refresh those screens. */
  kinds: OpKind[];
}

const MAX_SERVER_ATTEMPTS = 5;
const DEFAULT_MESSAGE = 'El servidor no aceptó este registro.';

let running = false;

/** The reason the server gave, wherever Nest put it (string, list, or nested {message}). */
export function serverMessage(error: any): string {
  let message = error?.response?.data?.message;
  if (message && typeof message === 'object' && !Array.isArray(message)) message = message.message;
  if (Array.isArray(message)) return message.join(', ');
  return typeof message === 'string' && message.trim() ? message : DEFAULT_MESSAGE;
}

/**
 * Sends the user's queued operations in the order they were made. A lost connection, a failing server or an
 * expired session stops the run and leaves everything still queued; an operation the server refuses is set
 * aside for the user to decide and the rest keep going. Safe to run again: the server ignores a repeated id.
 */
export async function syncOutbox(userId: string): Promise<SyncResult> {
  if (running) return { sent: 0, attention: 0, stopped: 'busy', kinds: [] };
  running = true;
  const result: SyncResult = { sent: 0, attention: 0, stopped: null, kinds: [] };
  try {
    await loadOutbox();
    const queued = (await opsForUser(userId)).filter((op) => op.status !== 'attention');
    for (const op of queued) {
      await updateOp(op.id, { status: 'sending' });
      try {
        await apiClient.post(op.url, op.body);
        await removeOp(op.id);
        result.sent += 1;
        if (!result.kinds.includes(op.kind)) result.kinds.push(op.kind);
      } catch (error: any) {
        if (isNetworkError(error)) {
          await updateOp(op.id, { status: 'pending' });
          result.stopped = 'network';
          break;
        }
        const status: number | undefined = error?.response?.status;
        if (status === 401) {
          await updateOp(op.id, { status: 'pending' });
          result.stopped = 'auth';
          break;
        }
        if (status === undefined || status >= 500 || status === 408 || status === 429) {
          const attempts = op.attempts + 1;
          if (attempts >= MAX_SERVER_ATTEMPTS) {
            await updateOp(op.id, { status: 'attention', attempts, error: 'El servidor no pudo procesarlo. Inténtalo de nuevo más tarde.' });
            result.attention += 1;
            continue;
          }
          await updateOp(op.id, { status: 'pending', attempts });
          result.stopped = 'server';
          break;
        }
        await updateOp(op.id, { status: 'attention', error: serverMessage(error) });
        result.attention += 1;
      }
    }
  } finally {
    running = false;
  }
  return result;
}

/** Puts an operation the server refused back in the queue. */
export function retryOp(id: string): Promise<void> {
  return updateOp(id, { status: 'pending', attempts: 0, error: undefined });
}

/** Throws an operation away (the user chose not to send it). */
export function discardOp(id: string): Promise<void> {
  return removeOp(id);
}
