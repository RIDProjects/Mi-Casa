import { getConnectivity, isNetworkError } from './connectivity';
import { enqueue, OpKind } from './outbox';
import { requestSync } from './syncTrigger';

export interface CreateOrQueueInput<T> {
  kind: OpKind;
  /** Endpoint the create is sent to (also used later by the outbox). */
  url: string;
  /** Account that makes the change; without one nothing can be queued safely. */
  userId: string | undefined;
  /** The full request body, including the client-generated `id`. */
  body: Record<string, unknown> & { id: string };
  /** Text for the pending list, e.g. "Medicina Ana". */
  label: string;
  detail?: string;
  /** Queue without trying to send now (something queued earlier has to reach the server first). */
  forceQueue?: boolean;
  /** The normal online request. */
  send: () => Promise<T>;
}

export type CreateOrQueueResult<T> = { queued: false; data: T } | { queued: true };

/**
 * Creates a record: sends it now when online, and keeps it on the phone to send later when there is no
 * connection (known, or discovered because the request never reached the server). A refusal from the
 * server is not queued: the user has to see it. The id is generated once by the caller, so a request that
 * did arrive but whose answer was lost is recognised by the server when the queue sends it again.
 */
export async function createOrQueue<T>(input: CreateOrQueueInput<T>): Promise<CreateOrQueueResult<T>> {
  const queueIt = async (): Promise<CreateOrQueueResult<T>> => {
    if (!input.userId) throw new Error('Inicia sesión para guardar datos en el teléfono.');
    await enqueue({ id: input.body.id, userId: input.userId, kind: input.kind, url: input.url, body: input.body, label: input.label, detail: input.detail });
    requestSync();
    return { queued: true };
  };
  if (input.forceQueue || !getConnectivity().online) return queueIt();
  try {
    return { queued: false, data: await input.send() };
  } catch (error) {
    if (isNetworkError(error)) return queueIt();
    throw error;
  }
}
