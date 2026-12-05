import { render, screen, act } from '@testing-library/react-native';
import OfflineBanner from '../OfflineBanner';
import { ThemeProvider } from '../../theme/ThemeContext';
import { markOffline, markOnline, resetConnectivityForTests } from '../../offline/connectivity';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const renderBanner = () => render(<ThemeProvider><OfflineBanner /></ThemeProvider>);

describe('OfflineBanner', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetConnectivityForTests();
  });
  afterEach(() => {
    resetConnectivityForTests();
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
});
