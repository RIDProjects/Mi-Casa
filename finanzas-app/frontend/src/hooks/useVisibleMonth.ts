import { useCallback, useEffect, useRef, useState } from 'react';
import { currentMonthParts, msUntilNextHavanaMidnight } from '../lib/dates';

export interface VisibleMonth {
  year: number;
  month: number;
}

type NumberOrUpdater = number | ((current: number) => number);

const resolve = (value: NumberOrUpdater, current: number): number =>
  typeof value === 'function' ? value(current) : value;

/**
 * Month the screen is showing. It starts on the current America/Havana month
 * and keeps following the calendar (focus, visibilitychange, next Havana
 * midnight) unless the user explicitly picked another month.
 */
export function useVisibleMonth() {
  const [visible, setVisible] = useState<VisibleMonth>(() => currentMonthParts());
  const pinnedRef = useRef(false);

  useEffect(() => {
    const sync = () => {
      if (pinnedRef.current) return;
      const next = currentMonthParts();
      setVisible(prev => (prev.year === next.year && prev.month === next.month ? prev : next));
    };

    const syncIfVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      sync();
    };

    sync();
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', syncIfVisible);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleMidnight = () => {
      // Small margin so the callback runs after the Havana day actually changed.
      timer = setTimeout(() => {
        sync();
        scheduleMidnight();
      }, msUntilNextHavanaMidnight() + 1000);
    };
    scheduleMidnight();

    return () => {
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', syncIfVisible);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);

  const apply = useCallback((updater: (prev: VisibleMonth) => VisibleMonth) => {
    setVisible(prev => {
      const next = updater(prev);
      const calendar = currentMonthParts();
      // Navigating back to the calendar month resumes following the calendar.
      pinnedRef.current = !(next.year === calendar.year && next.month === calendar.month);
      return next;
    });
  }, []);

  const setYear = useCallback((value: NumberOrUpdater) => {
    apply(prev => ({ ...prev, year: resolve(value, prev.year) }));
  }, [apply]);

  const setMonth = useCallback((value: NumberOrUpdater) => {
    apply(prev => ({ ...prev, month: resolve(value, prev.month) }));
  }, [apply]);

  return { year: visible.year, month: visible.month, setYear, setMonth };
}
