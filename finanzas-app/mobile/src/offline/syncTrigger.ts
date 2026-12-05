/**
 * Lets any screen ask for the outbox to be sent right away (after queueing something) without knowing
 * who does the sending: OutboxSyncer registers itself here while a user is signed in.
 */
let requester: (() => void) | null = null;

export function setSyncRequester(fn: (() => void) | null): void {
  requester = fn;
}

/** Asks for a send soon. Requests made together become one run; does nothing when nobody is listening. */
export function requestSync(): void {
  requester?.();
}
