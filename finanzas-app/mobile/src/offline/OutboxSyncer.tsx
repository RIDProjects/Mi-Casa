import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { getConnectivity, subscribeConnectivity } from './connectivity';
import { syncOutbox } from './syncRunner';
import { setSyncRequester } from './syncTrigger';

const DEBOUNCE_MS = 300;
const RETRY_MS = 60_000;

/**
 * Sends what was queued without a connection, on its own: when the app starts, when the connection comes
 * back, when the app returns to the foreground, right after something is queued, and every minute while open.
 * Renders nothing. While nobody is signed in it does nothing, so queued data is never sent under another account.
 */
export default function OutboxSyncer() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const run = async () => {
      if (cancelled || !getConnectivity().online) return;
      const result = await syncOutbox(userId);
      // Whatever was sent changes totals and lists on several screens: refresh them all.
      if (!cancelled && result.sent > 0) void queryClient.invalidateQueries();
    };
    // Requests made together (several queued items, a reconnect plus a foreground) become one run.
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void run(), DEBOUNCE_MS);
    };

    setSyncRequester(schedule);
    schedule();
    const unsubscribeConnectivity = subscribeConnectivity(() => {
      if (getConnectivity().online) schedule();
    });
    const appState = AppState.addEventListener('change', (status) => {
      if (status === 'active') schedule();
    });
    const interval = setInterval(schedule, RETRY_MS);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      clearInterval(interval);
      unsubscribeConnectivity();
      appState.remove();
      setSyncRequester(null);
    };
  }, [userId, queryClient]);

  return null;
}
