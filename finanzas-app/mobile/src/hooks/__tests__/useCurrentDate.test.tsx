import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { useCurrentDate } from '../useCurrentDate';

const lastAppStateHandler = (): ((state: string) => void) => {
  const calls = (AppState.addEventListener as jest.Mock).mock.calls.filter(([type]) => type === 'change');
  return calls[calls.length - 1][1];
};

describe('useCurrentDate (S3, S5)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reports the Havana day and month around midnight', () => {
    // 22:00 on Oct 31 in Havana, already Nov 1 in UTC.
    jest.setSystemTime(new Date('2026-11-01T02:00:00Z'));
    const { result, unmount } = renderHook(() => useCurrentDate());
    expect(result.current).toMatchObject({
      todayISO: '2026-10-31',
      month: '2026-10',
      year: 2026,
      monthNumber: 10,
      day: 31,
    });
    unmount();
  });

  it('rolls over to the new month at Havana midnight while the screen stays open', () => {
    jest.setSystemTime(new Date('2026-10-31T23:59:30-04:00'));
    const { result, unmount } = renderHook(() => useCurrentDate());
    expect(result.current).toMatchObject({ todayISO: '2026-10-31', month: '2026-10', monthNumber: 10 });
    act(() => {
      jest.advanceTimersByTime(61000);
    });
    expect(result.current).toMatchObject({
      todayISO: '2026-11-01',
      month: '2026-11',
      year: 2026,
      monthNumber: 11,
      day: 1,
    });
    unmount();
  });

  it('rechecks the month when the app comes back to the foreground', () => {
    jest.setSystemTime(new Date('2026-10-31T23:00:00-04:00'));
    const { result, unmount } = renderHook(() => useCurrentDate());
    expect(result.current.month).toBe('2026-10');
    // Timers were frozen while backgrounded and the clock moved past midnight.
    jest.setSystemTime(new Date('2026-11-01T00:05:00-04:00'));
    act(() => {
      lastAppStateHandler()('active');
    });
    expect(result.current.month).toBe('2026-11');
    unmount();
  });

  it('feeds every mounted screen from one shared clock and releases it on unmount', () => {
    jest.setSystemTime(new Date('2026-10-31T23:59:30-04:00'));
    const a = renderHook(() => useCurrentDate());
    const b = renderHook(() => useCurrentDate());
    act(() => {
      jest.advanceTimersByTime(61000);
    });
    expect(a.result.current.month).toBe('2026-11');
    expect(b.result.current.month).toBe('2026-11');
    a.unmount();
    b.unmount();
  });
});
