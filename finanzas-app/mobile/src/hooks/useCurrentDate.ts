import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { havanaParts } from '../utils/dates';

const pad = (n: number): string => String(n).padStart(2, '0');

export interface CurrentDate {
  /** Havana calendar day, AAAA-MM-DD. */
  todayISO: string;
  /** Havana month, AAAA-MM. */
  month: string;
  year: number;
  /** 1-12 */
  monthNumber: number;
  day: number;
}

export const currentDateSnapshot = (now: Date = new Date()): CurrentDate => {
  const { year, month, day } = havanaParts(now);
  const monthStr = `${year}-${pad(month)}`;
  return {
    todayISO: `${monthStr}-${pad(day)}`,
    month: monthStr,
    year,
    monthNumber: month,
    day,
  };
};

// One clock shared by every mounted screen (S5): a timer fires right after the
// next Havana midnight and the app re-checks whenever it returns to the
// foreground. Screens that stay open therefore move to the new month without a
// remount, and query keys that use the month follow along.
type Listener = (current: CurrentDate) => void;

const listeners = new Set<Listener>();
let timer: ReturnType<typeof setTimeout> | null = null;
let appStateSubscription: { remove?: () => void } | null = null;

const msUntilNextHavanaMidnight = (now: Date): number => {
  const { hour, minute, second } = havanaParts(now);
  const elapsedToday = ((hour * 60 + minute) * 60 + second) * 1000 + now.getMilliseconds();
  // Small guard so the wake-up always lands on the new calendar day.
  return Math.max(1000, 86400000 - elapsedToday) + 500;
};

const scheduleMidnightCheck = () => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    notify();
    scheduleMidnightCheck();
  }, msUntilNextHavanaMidnight(new Date()));
  // Timers do not keep Jest/React Native's app alive on their own.
  (timer as unknown as { unref?: () => void })?.unref?.();
};

const notify = () => {
  const next = currentDateSnapshot();
  listeners.forEach((listener) => listener(next));
};

const subscribe = (listener: Listener): (() => void) => {
  listeners.add(listener);
  if (listeners.size === 1) {
    appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        notify();
        scheduleMidnightCheck();
      }
    });
    scheduleMidnightCheck();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      appStateSubscription?.remove?.();
      appStateSubscription = null;
    }
  };
};

/**
 * Reactive Havana "today"/"current month" (S3, S5). Use `month`/`year`/
 * `monthNumber` for query keys and default month state, and `todayISO` for
 * default dates and day labels.
 */
export function useCurrentDate(): CurrentDate {
  const [current, setCurrent] = useState<CurrentDate>(() => currentDateSnapshot());

  // Any render (screen focus, refetch) recomputes the calendar day, so even a
  // missed timer cannot leave the screen on yesterday's month.
  const fresh = currentDateSnapshot();
  if (fresh.todayISO !== current.todayISO) setCurrent(fresh);

  useEffect(
    () =>
      subscribe((next) => {
        setCurrent((previous) => (previous.todayISO === next.todayISO ? previous : next));
      }),
    [],
  );

  return fresh.todayISO === current.todayISO ? current : fresh;
}
