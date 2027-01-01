import { render, screen, act } from '@testing-library/react-native';
import OfflineBanner from '../OfflineBanner';
import { ThemeProvider } from '../../theme/ThemeContext';
import { markOffline, markOnline, resetConnectivityForTests } from '../../offline/connectivity';
import { recordServedFromCache, resetServedCacheForTests } from '../../offline/servedCache';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const renderBanner = () => render(<ThemeProvider><OfflineBanner /></ThemeProvider>);

describe('OfflineBanner', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetConnectivityForTests();
    resetServedCacheForTests();
  });
  afterEach(() => {
    resetConnectivityForTests();
    resetServedCacheForTests();
    jest.useRealTimers();
  });

  it('shows nothing while online', () => {
    renderBanner();
    expect(screen.queryByText(/Sin conexión/)).toBeNull();
  });

  it('appears when the connection is lost and says how old the data is', () => {
    markOnline();
    jest.setSystemTime(Date.now() + 2 * 3_600_000);
    renderBanner();
    act(() => markOffline());
    expect(screen.getByText('Sin conexión')).toBeTruthy();
    expect(screen.getByText('Mostrando datos de hace 2 h')).toBeTruthy();
  });

  it('says it shows the last saved data when it never connected in this session', () => {
    renderBanner();
    act(() => markOffline());
    expect(screen.getByText('Mostrando los últimos datos guardados')).toBeTruthy();
  });

  it('disappears when the connection comes back', () => {
    renderBanner();
    act(() => markOffline());
    expect(screen.getByText('Sin conexión')).toBeTruthy();
    act(() => markOnline());
    expect(screen.queryByText('Sin conexión')).toBeNull();
  });

  it('is announced to screen readers as an alert', () => {
    renderBanner();
    act(() => markOffline());
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('shows the Havana day the displayed data was saved when it came from cache', () => {
    jest.setSystemTime(new Date('2026-11-05T15:00:00Z'));
    // 2026-10-31 23:00 Havana (already 1 Nov in UTC).
    recordServedFromCache(new Date('2026-11-01T03:00:00Z').getTime());
    renderBanner();
    act(() => markOffline());
    expect(screen.getByText('Datos guardados el 31/10/2026')).toBeTruthy();
  });

  it('shows the oldest saved time when several cached responses are on screen', () => {
    recordServedFromCache(new Date('2026-11-05T12:00:00Z').getTime());
    recordServedFromCache(new Date('2026-11-01T03:00:00Z').getTime());
    renderBanner();
    act(() => markOffline());
    expect(screen.getByText('Datos guardados el 31/10/2026')).toBeTruthy();
  });

  it('keeps the saved-on notice while cached data is shown even after the connection returns', () => {
    recordServedFromCache(new Date('2026-11-01T03:00:00Z').getTime());
    renderBanner();
    act(() => markOffline());
    act(() => markOnline());
    expect(screen.queryByText('Sin conexión')).toBeNull();
    expect(screen.getByText('Datos guardados el 31/10/2026')).toBeTruthy();
  });
});
