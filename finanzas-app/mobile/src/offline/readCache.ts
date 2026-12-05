import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Last successful GET responses, kept on the phone so the app can show them without a connection.
 * One AsyncStorage entry per request plus an index (oldest first) used to cap the cache.
 */
const ENTRY_PREFIX = 'rc:v1:e:';
const INDEX_KEY = 'rc:v1:index';
const DEFAULT_MAX_ENTRIES = 150;

export interface CachedRead {
  data: unknown;
  /** When it was saved (ms since epoch). */
  at: number;
}

// Saves read-modify-write the index; run them one at a time so concurrent responses cannot lose entries.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
};

async function readIndex(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(INDEX_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRead(key: string, data: unknown, options: { max?: number } = {}): Promise<void> {
  const max = options.max ?? DEFAULT_MAX_ENTRIES;
  return serial(async () => {
    try {
      const entry: CachedRead = { data, at: Date.now() };
      await AsyncStorage.setItem(ENTRY_PREFIX + key, JSON.stringify(entry));
      const index = (await readIndex()).filter((k) => k !== key);
      index.push(key);
      const evicted = index.splice(0, Math.max(0, index.length - max));
      if (evicted.length) await AsyncStorage.multiRemove(evicted.map((k) => ENTRY_PREFIX + k));
      await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(index));
    } catch {
      // A full or unavailable storage must never break a request.
    }
  });
}

export async function loadRead(key: string): Promise<CachedRead | null> {
  try {
    const raw = await AsyncStorage.getItem(ENTRY_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.at === 'number' ? (parsed as CachedRead) : null;
  } catch {
    return null;
  }
}

/** Forgets every saved response (sign-out: the next user must not see the previous one's data). */
export function clearReadCache(): Promise<void> {
  return serial(async () => {
    try {
      const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('rc:v1:'));
      if (keys.length) await AsyncStorage.multiRemove(keys);
    } catch {
      // ignore
    }
  });
}
