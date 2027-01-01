import { useSyncExternalStore } from 'react';

/**
 * Oldest saved time of the cached responses currently shown on screen (S12).
 * Every GET answered from the read cache records its `at` here; the offline
 * banner uses it to show "Datos guardados el <fecha>" so cached data (already
 * stale, or from a previous Havana month) is never presented as current data.
 *
 * Session scope: the notice clears once fresh server data replaces the cached
 * copies (a successful non-cached GET) and on sign-out.
 */
interface ServedCacheState {
  /** Oldest `at` among the cached responses served since the last fresh data. */
  oldestAt: number | null;
}

let state: ServedCacheState = { oldestAt: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export const getServedCacheAt = (): number | null => state.oldestAt;

export function recordServedFromCache(at: number): void {
  if (state.oldestAt !== null && state.oldestAt <= at) return;
  state = { oldestAt: at };
  emit();
}

/** Fresh server data arrived: the displayed data is no longer a saved copy. */
export function clearServedCache(): void {
  if (state.oldestAt === null) return;
  state = { oldestAt: null };
  emit();
}

export function subscribeServedCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useServedCacheAt(): number | null {
  return useSyncExternalStore(subscribeServedCache, getServedCacheAt, getServedCacheAt);
}

export function resetServedCacheForTests(): void {
  state = { oldestAt: null };
  listeners.clear();
}
