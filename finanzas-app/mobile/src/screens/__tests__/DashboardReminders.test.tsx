import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DashboardScreen from '../DashboardScreen';
import { ThemeProvider } from '../../theme/ThemeContext';
import apiClient from '../../services/apiClient';
import { markOffline, resetConnectivityForTests } from '../../offline/connectivity';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
// Decorative entrance animation (Reveal) ticks with real timers in Jest and never
// stops on unmount, which keeps act() warnings and open handles alive after the test.
jest.mock('../../components/ui/Reveal', () => {
  const React = require('react');
  return { __esModule: true, default: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 7, name: 'Ana Pérez', email: 'ana@example.com', roles: [] } }),
}));
jest.mock('../../services/apiClient', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

const mockCurrent = { todayISO: '2026-11-15', month: '2026-11', year: 2026, monthNumber: 11, day: 15 };
jest.mock('../../hooks/useCurrentDate', () => ({ useCurrentDate: () => mockCurrent }));

const mockGet = apiClient.get as jest.Mock;
const mockPost = apiClient.post as jest.Mock;

const reminder = (over: any = {}) => ({
  id: 'r1',
  obligationType: 'cuota',
  obligationId: 'o1',
  month: '2026-11',
  label: 'Cuota del auto',
  amountLocal: 250,
  status: 'pending',
  confirmedAt: null,
  paymentReference: null,
  ...over,
});

const summaryPayload = {
  budget: { totalIncome: 1000, totalExpenses: 500, available: 500 },
  emergencyFund: { current: 0 },
  localCurrency: 'USD',
  month: { income: 1000, spent: 0, remaining: 1000 },
};

let pendingList: any[] = [];
const mockApi = () => {
  mockGet.mockImplementation((url: string) => {
    if (url === '/summary') return Promise.resolve({ data: summaryPayload });
    if (url === '/installment-reminders/pending') return Promise.resolve({ data: pendingList });
    if (url === '/summary/debt-health') return Promise.resolve({ data: { status: 'sin_deudas' } });
    return Promise.resolve({ data: [] });
  });
  mockPost.mockImplementation((url: string) => {
    if (url.endsWith('/confirm') || url.endsWith('/dismiss')) return Promise.resolve({ data: reminder() });
    return Promise.resolve({ data: {} });
  });
};

let client: QueryClient;
const ui = () => (
  <QueryClientProvider client={client}>
    <ThemeProvider>
      <DashboardScreen />
    </ThemeProvider>
  </QueryClientProvider>
);
const renderDashboard = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(ui());
};
const getCalls = (url: string) => mockGet.mock.calls.filter(([u]) => u === url).length;

describe('DashboardScreen — installment payment reminders (S13)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetConnectivityForTests();
    Object.assign(mockCurrent, { todayISO: '2026-11-15', month: '2026-11', year: 2026, monthNumber: 11, day: 15 });
    pendingList = [reminder()];
    mockApi();
  });
  afterEach(() => resetConnectivityForTests());

  it('shows the pending reminders of the current Havana month with label, amount and both actions', async () => {
    pendingList = [
      reminder(),
      reminder({ id: 'r2', obligationType: 'debt', label: 'Deuda con Juan', amountLocal: 80.5 }),
    ];
    renderDashboard();

    expect(await screen.findByText('Recordatorios de pago')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/installment-reminders/pending', { params: { month: '2026-11' } });
    expect(screen.getByText('Cuota del auto')).toBeTruthy();
    expect(screen.getByText('US$ 250.00')).toBeTruthy();
    expect(screen.getByText('Deuda con Juan')).toBeTruthy();
    expect(screen.getByText('US$ 80.50')).toBeTruthy();
    expect(screen.getAllByText('Lo pagué')).toHaveLength(2);
    expect(screen.getAllByText('No lo pagué')).toHaveLength(2);
  });

  it('re-queries the pending reminders when the Havana month rolls over (S5)', async () => {
    const { rerender } = renderDashboard();
    await screen.findByText('Recordatorios de pago');
    expect(mockGet).toHaveBeenCalledWith('/installment-reminders/pending', { params: { month: '2026-11' } });

    Object.assign(mockCurrent, { todayISO: '2026-12-01', month: '2026-12', year: 2026, monthNumber: 12, day: 1 });
    rerender(ui());

    await waitFor(() =>
      expect(mockGet).toHaveBeenCalledWith('/installment-reminders/pending', { params: { month: '2026-12' } }),
    );
  });

  it('confirms once on double tap, disables while sending and refreshes summary, obligation and pending list', async () => {
    let resolvePost!: (value: any) => void;
    mockPost.mockImplementation((url: string) => {
      if (url === '/installment-reminders/r1/confirm') {
        pendingList = [];
        return new Promise((resolve) => {
          resolvePost = resolve;
        });
      }
      return Promise.resolve({ data: {} });
    });
    renderDashboard();
    await screen.findByText('Cuota del auto');

    const summaryBefore = getCalls('/summary');
    const cuotasBefore = getCalls('/cuotas');
    const pendingBefore = getCalls('/installment-reminders/pending');

    const btn = screen.getByText('Lo pagué');
    fireEvent.press(btn);
    fireEvent.press(btn);

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    expect(mockPost).toHaveBeenCalledWith('/installment-reminders/r1/confirm');
    // While the request is in flight the labels remain disabled and no second request is sent.
    expect(getCalls('/installment-reminders/pending')).toBe(pendingBefore);

    resolvePost({ data: reminder({ status: 'confirmed' }) });

    // Compare booleans: a failing `toBeNull()` pretty-prints the ReactTestInstance
    // tree (fibers, circular refs), which made each retry take seconds in CI.
    await waitFor(() => expect(screen.queryByText('Cuota del auto') === null).toBe(true));
    expect(getCalls('/summary')).toBeGreaterThan(summaryBefore);
    expect(getCalls('/cuotas')).toBeGreaterThan(cuotasBefore);
    expect(getCalls('/installment-reminders/pending')).toBeGreaterThan(pendingBefore);
  });

  it('dismisses with "No lo pagué" and refreshes the pending list without confirming a payment', async () => {
    mockPost.mockImplementation((url: string) => {
      if (url === '/installment-reminders/r1/dismiss') {
        pendingList = [];
        return Promise.resolve({ data: reminder({ status: 'dismissed' }) });
      }
      return Promise.resolve({ data: {} });
    });
    renderDashboard();
    await screen.findByText('Cuota del auto');

    const summaryBefore = getCalls('/summary');
    fireEvent.press(screen.getByText('No lo pagué'));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith('/installment-reminders/r1/dismiss'),
    );
    await waitFor(() => expect(screen.queryByText('Cuota del auto') === null).toBe(true));
    expect(mockPost).not.toHaveBeenCalledWith(expect.stringContaining('/confirm'));
    expect(getCalls('/summary')).toBe(summaryBefore);
  });

  it('shows a short offline message and does not send the action while offline', async () => {
    markOffline();
    renderDashboard();
    await screen.findByText('Cuota del auto');

    expect(screen.getByText('Sin conexión: confirma cuando vuelvas a estar en línea.')).toBeTruthy();
    fireEvent.press(screen.getByText('Lo pagué'));
    fireEvent.press(screen.getByText('No lo pagué'));
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('hides the reminders card when there are no pending reminders', async () => {
    pendingList = [];
    renderDashboard();
    expect(await screen.findByText('+US$ 1,000.00')).toBeTruthy();
    expect(screen.queryByText('Recordatorios de pago')).toBeNull();
  });
});
