import { renderHook, act } from '@testing-library/react';
import { useVisibleMonth } from '../useVisibleMonth';

describe('useVisibleMonth', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('starts on the current Havana month', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-31T23:30:00-04:00'));
    const { result } = renderHook(() => useVisibleMonth());
    expect(result.current.year).toBe(2026);
    expect(result.current.month).toBe(10);
  });

  it('follows the calendar month on window focus', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-31T23:30:00-04:00'));
    const { result } = renderHook(() => useVisibleMonth());

    jest.setSystemTime(new Date('2026-11-02T12:00:00-05:00'));
    act(() => { window.dispatchEvent(new Event('focus')); });

    expect(result.current.year).toBe(2026);
    expect(result.current.month).toBe(11);
  });

  it('follows the calendar month on visibilitychange', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-15T12:00:00-04:00'));
    const { result } = renderHook(() => useVisibleMonth());

    jest.setSystemTime(new Date('2027-01-02T12:00:00-05:00'));
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });

    expect(result.current.year).toBe(2027);
    expect(result.current.month).toBe(1);
  });

  it('rolls over at the next Havana midnight without any user action', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-31T23:59:00-04:00'));
    const { result } = renderHook(() => useVisibleMonth());
    expect(result.current.month).toBe(10);

    act(() => { jest.advanceTimersByTime(61_000); });

    expect(result.current.year).toBe(2026);
    expect(result.current.month).toBe(11);
  });

  it('stays on the month the user explicitly picked when the calendar changes', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-15T12:00:00-04:00'));
    const { result } = renderHook(() => useVisibleMonth());

    act(() => { result.current.setMonth((m: number) => m - 1); });
    expect(result.current.month).toBe(9);

    jest.setSystemTime(new Date('2026-11-02T12:00:00-05:00'));
    act(() => { window.dispatchEvent(new Event('focus')); });

    expect(result.current.month).toBe(9);
    expect(result.current.year).toBe(2026);
  });

  it('resumes following the calendar after the user navigates back to the current month', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-02T12:00:00-05:00'));
    const { result } = renderHook(() => useVisibleMonth());

    act(() => { result.current.setMonth(10); });
    act(() => { result.current.setMonth(11); });

    jest.setSystemTime(new Date('2026-12-02T12:00:00-05:00'));
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });

    expect(result.current.month).toBe(12);
  });
});
