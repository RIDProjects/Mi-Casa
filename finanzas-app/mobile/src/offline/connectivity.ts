import { useSyncExternalStore } from 'react';
import { API_BASE_URL } from '../config/api';

/**
 * Whether the app can reach the server. There is no native network module (the app ships by OTA),
 * so it is inferred: a request that fails on the network marks the app offline, a successful request
 * marks it online, and while offline the server's /health is probed on a timer.
 */
export interface Connectivity {
  online: boolean;
  /** When a request last succeeded (ms since epoch); null before the first one. */
  lastOnlineAt: number | null;
}

const PROBE_INTERVAL_MS = 15_000;
const PROBE_TIMEOUT_MS = 5_000;

let state: Connectivity = { online: true, lastOnlineAt: null };
const listeners = new Set<() => void>();
let probeTimer: ReturnType<typeof setInterval> | null = null;

const emit = () => listeners.forEach((listener) => listener());

export const getConnectivity = (): Connectivity => state;

export function subscribeConnectivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The server root (where /health lives) from the API base URL, e.g. http://host:3001/api/v1 -> http://host:3001/health. */
export function healthUrl(apiBaseUrl: string = API_BASE_URL): string {
  return `${apiBaseUrl.replace(/\/+$/, '').replace(/\/api\/v\d+$/, '')}/health`;
}

/** A request that never got an answer (no connection, DNS, timeout), as opposed to a server error. */
export function isNetworkError(error: any): boolean {
  if (!error || !error.isAxiosError || error.response) return false;
  return error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT' || /network error|timeout/i.test(String(error.message));
}

function stopProbing() {
  if (probeTimer) clearInterval(probeTimer);
  probeTimer = null;
}

/** Asks the server directly; true (and back online) when it answers. */
export async function probeNow(): Promise<boolean> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS) : null;
  try {
    const res = await fetch(healthUrl(), { method: 'GET', signal: controller?.signal });
    if (res.ok) {
      markOnline();
      return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Re-checks the server when the app returns to the foreground, only if it was offline. */
export async function recheckConnectivity(): Promise<void> {
  if (!state.online) await probeNow();
}

export function markOnline(): void {
  const wasOnline = state.online;
  state = { online: true, lastOnlineAt: Date.now() };
  if (!wasOnline) {
    stopProbing();
    emit();
  }
}

export function markOffline(): void {
  if (!state.online) return;
  state = { ...state, online: false };
  emit();
  if (!probeTimer) probeTimer = setInterval(() => void probeNow(), PROBE_INTERVAL_MS);
}

export function useConnectivity(): Connectivity {
  return useSyncExternalStore(subscribeConnectivity, getConnectivity, getConnectivity);
}

export function resetConnectivityForTests(): void {
  stopProbing();
  state = { online: true, lastOnlineAt: null };
  listeners.clear();
}
