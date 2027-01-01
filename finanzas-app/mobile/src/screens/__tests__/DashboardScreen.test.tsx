import { render, fireEvent, screen, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { enqueue, resetOutboxForTests } from '../../offline/outbox';
import DashboardScreen from '../DashboardScreen';
import { ThemeProvider } from '../../theme/ThemeContext';
import apiClient from '../../services/apiClient';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 7, name: 'Ana Pérez', email: 'ana@example.com', roles: [] } }),
}));
jest.mock('../../services/apiClient', () => ({ __esModule: true, default: { get: jest.fn() } }));

const mockGet = apiClient.get as jest.Mock;

interface Routes {
  summary?: any;
  notifications?: any[];
  cards?: any[];
  cuotas?: any[];
  summaryFails?: boolean;
  debtHealth?: any;
  transactions?: any[];
}

const mockApi = ({ summary, notifications = [], cards = [], cuotas = [], summaryFails, debtHealth, transactions = [] }: Routes) => {
  mockGet.mockImplementation((url: string) => {
    if (url === '/summary') {
      return summaryFails ? Promise.reject(new Error('boom')) : Promise.resolve({ data: summary });
    }
    if (url === '/notifications') return Promise.resolve({ data: notifications });
    if (url === '/credit-cards') return Promise.resolve({ data: cards });
    if (url === '/cuotas') return Promise.resolve({ data: cuotas });
    if (url === '/transactions') return Promise.resolve({ data: transactions });
    if (url === '/summary/debt-health') return Promise.resolve({ data: debtHealth ?? { status: 'sin_deudas' } });
    return Promise.resolve({ data: [] });
  });
};

const pad2 = (n: number) => String(n).padStart(2, '0');
const bootNow = new Date();
const initialCurrent = {
  todayISO: `${bootNow.getFullYear()}-${pad2(bootNow.getMonth() + 1)}-${pad2(bootNow.getDate())}`,
  month: `${bootNow.getFullYear()}-${pad2(bootNow.getMonth() + 1)}`,
  year: bootNow.getFullYear(),
  monthNumber: bootNow.getMonth() + 1,
  day: bootNow.getDate(),
};
const mockCurrent = { ...initialCurrent };
jest.mock('../../hooks/useCurrentDate', () => ({ useCurrentDate: () => mockCurrent }));

let dashClient: QueryClient;
const dashUi = () => (
  <QueryClientProvider client={dashClient}>
    <ThemeProvider>
      <DashboardScreen />
    </ThemeProvider>
  </QueryClientProvider>
);
const renderDashboard = () => {
  dashClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(dashUi());
};

const nested = (income: number, expenses: number, available: number, extra: any = {}) => ({
  budget: { totalIncome: income, totalExpenses: expenses, available },
  emergencyFund: { current: 750 },
  localCurrency: 'USD',
  ...extra,
});

describe('DashboardScreen', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    Object.assign(mockCurrent, initialCurrent);
    await resetOutboxForTests();
  });

  it('tells on the home screen that records are waiting to be sent, and opens Sincronización', async () => {
    mockGet.mockImplementation(() => new Promise(() => {}));
    await enqueue({ id: 'p1', userId: 7 as unknown as string, kind: 'transaction', url: '/transactions', body: { id: 'p1' }, label: 'Taxi' });
    renderDashboard();
    expect(await screen.findByText('1 registro pendiente de enviar')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Registros pendientes de enviar'));
    expect(mockNavigate).toHaveBeenCalledWith('Mas', { screen: 'Sincronizacion' });
  });

  it('shows no pending notice when nothing is waiting', async () => {
    mockGet.mockImplementation(() => new Promise(() => {}));
    renderDashboard();
    await act(async () => {});
    expect(screen.queryByLabelText('Registros pendientes de enviar')).toBeNull();
  });

  it('shows the skeleton while the summary loads', () => {
    mockGet.mockImplementation(() => new Promise(() => {}));
    renderDashboard();
    expect(screen.getByTestId('dashboard-skeleton')).toBeTruthy();
    expect(screen.queryByText('Disponible del mes')).toBeNull();
  });

  it('maps the nested summary and shows the values', async () => {
    mockApi({ summary: nested(2000, 500, 1500) });
    renderDashboard();
    expect(await screen.findByText('+US$ 1,500.00')).toBeTruthy();
    expect(screen.getByText('US$ 2,000.00')).toBeTruthy();
    expect(screen.getByText('US$ 500.00')).toBeTruthy();
    expect(screen.getByText(/por día/)).toBeTruthy();
    expect(screen.queryByText('Fondo Emergencia')).toBeNull();
    expect(screen.getByText('25%')).toBeTruthy();
    expect(screen.getByText('75.0%')).toBeTruthy();
    expect(screen.getByText(/Ana/)).toBeTruthy();
  });

  describe('recent movements', () => {
    const today = new Date();
    const iso = (offset: number) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    it('lists the 3 latest movements and links to the full list', async () => {
      mockApi({
        summary: nested(2000, 500, 1500),
        transactions: [
          { id: 't1', tipo: 'gasto', concepto: 'Mercado', categoria: 'Comida', monto: 40, fecha: iso(0) },
          { id: 't2', tipo: 'ingreso_fijo', concepto: 'Salario', categoria: null, monto: 1000, fecha: iso(1) },
          { id: 't3', tipo: 'gasto', concepto: 'Farmacia', categoria: 'Salud', monto: 10, fecha: iso(2) },
          { id: 't4', tipo: 'gasto', concepto: 'Viejo', categoria: 'Otros', monto: 5, fecha: iso(3) },
        ],
      });
      renderDashboard();
      expect(await screen.findByText('Últimos movimientos')).toBeTruthy();
      expect(screen.getByText('Mercado')).toBeTruthy();
      expect(screen.getByText('Hoy · Comida')).toBeTruthy();
      expect(screen.getByText('Ayer')).toBeTruthy();
      expect(screen.getByText('Salario')).toBeTruthy();
      expect(screen.getByText('Farmacia')).toBeTruthy();
      expect(screen.queryByText('Viejo')).toBeNull();

      fireEvent.press(screen.getByLabelText('Ver todos los movimientos'));
      expect(mockNavigate).toHaveBeenCalledWith('Movimientos');
    });

    it('hides the section when there are no movements', async () => {
      mockApi({ summary: nested(100, 20, 80) });
      renderDashboard();
      await screen.findByText('+US$ 80.00');
      expect(screen.queryByText('Últimos movimientos')).toBeNull();
    });
  });

  it('shows the debt health verdict when there are debts', async () => {
    mockApi({
      summary: nested(3000, 1000, 2000),
      debtHealth: {
        status: 'atencion', debtToIncomePercent: 25, monthlyIncome: 3000, monthlyDebtService: 750,
        available: 600, extraPayment: 300, totalBalance: 7500, monthsToPayoff: 24, horizon: 'mediano', feasible: true, lines: [],
      },
    });
    renderDashboard();
    expect(await screen.findByText('Atención con tus deudas')).toBeTruthy();
    expect(screen.getByText('25%', { exact: true })).toBeTruthy();
    expect(screen.getByText(/24 meses/)).toBeTruthy();
    expect(screen.getByText(/mediano plazo/)).toBeTruthy();
  });

  it('hides the debt health card when there are no debts', async () => {
    mockApi({ summary: nested(100, 20, 80), debtHealth: { status: 'sin_deudas' } });
    renderDashboard();
    expect(await screen.findByText('+US$ 80.00')).toBeTruthy();
    expect(screen.queryByText('Salud de tus deudas')).toBeNull();
  });

  it('shows an error state and retries the summary', async () => {
    mockApi({ summaryFails: true });
    renderDashboard();
    expect(await screen.findByText('Algo salió mal', {}, { timeout: 4000 })).toBeTruthy();
    const calls = () => mockGet.mock.calls.filter(([url]) => url === '/summary').length;
    const before = calls();
    mockApi({ summary: nested(100, 20, 80) });
    fireEvent.press(screen.getByText('Reintentar'));
    await waitFor(() => expect(calls()).toBeGreaterThan(before));
    expect(await screen.findByText('+US$ 80.00')).toBeTruthy();
    expect(screen.queryByText('Algo salió mal')).toBeNull();
  });

  it('handles empty data without breaking', async () => {
    mockApi({ summary: {} });
    renderDashboard();
    expect(await screen.findByText('+US$ 0.00')).toBeTruthy();
    expect(screen.getByText('0%')).toBeTruthy();
    expect(screen.getByText(/Aún no hay movimientos/)).toBeTruthy();
    expect(screen.queryByText('Ingresos vs Gastos')).toBeNull();
    expect(screen.queryByText('Tarjetas de crédito')).toBeNull();
  });

  it('warns when expenses exceed income and caps the ring at 100%', async () => {
    mockApi({ summary: nested(100, 250, -150) });
    renderDashboard();
    expect((await screen.findAllByText('US$ -150.00')).length).toBe(1);
    expect(screen.getByText('100%')).toBeTruthy();
    expect(screen.getByText(/gastando más de lo que ingresas/)).toBeTruthy();
  });

  it('shows the unread badge, cards and active cuotas, and navigates', async () => {
    mockApi({
      summary: nested(1000, 100, 900),
      notifications: [{ id: '1', isRead: false }, { id: '2', isRead: true }, { id: '3', isRead: false }],
      cards: [{ id: 'c1', banco: 'Banco X', nombreTarjeta: 'Visa Oro', lineaCredito: 1000, saldoActual: 250, utilizationPercent: 25 }],
      cuotas: [
        { id: 'q1', description: 'Laptop', totalInstallments: 12, paidInstallments: 3, installmentAmount: 90 },
        { id: 'q2', description: 'Pagada', totalInstallments: 2, paidInstallments: 2, installmentAmount: 10 },
      ],
    });
    renderDashboard();
    expect(await screen.findByText('Visa Oro')).toBeTruthy();
    expect(screen.getByText('Disponible: US$ 750.00')).toBeTruthy();
    expect(screen.getByText('Laptop')).toBeTruthy();
    expect(screen.getByText('3/12')).toBeTruthy();
    expect(screen.queryByText('Pagada')).toBeNull();
    expect(await screen.findByText('2')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Notificaciones'));
    expect(mockNavigate).toHaveBeenCalledWith('Notificaciones');
    fireEvent.press(screen.getByText('Vencimientos'));
    expect(mockNavigate).toHaveBeenCalledWith('Vencimientos');
  });

  it('uses the real month remaining in the hero instead of the planned surplus (S2, S3)', async () => {
    mockApi({
      summary: nested(1000, 600, 400, {
        month: { income: 1000, spent: 0, remaining: 1000 },
      }),
    });
    renderDashboard();
    expect(await screen.findByText('+US$ 1,000.00')).toBeTruthy();
    expect(screen.queryByText('+US$ 400.00')).toBeNull();
    expect(screen.queryByText('US$ 600.00')).toBeNull();
    expect(screen.getAllByText('US$ 1,000.00').length).toBeGreaterThan(0);
    expect(screen.getByText('US$ 0.00')).toBeTruthy();
  });

  it('shows real month income and spent on the Ingresos/Gastos cards instead of the plan (S10)', async () => {
    mockApi({
      summary: nested(1000, 600, 400, {
        month: { income: 1000, spent: 250, remaining: 750 },
      }),
    });
    renderDashboard();
    expect(await screen.findByText('Ingresos')).toBeTruthy();
    expect(screen.getByText('Gastos')).toBeTruthy();
    expect(screen.getByText('US$ 250.00')).toBeTruthy();
    expect(screen.queryByText('US$ 600.00')).toBeNull();
    expect(screen.getByText('Tasa de ahorro 75.0%')).toBeTruthy();
  });

  it('uses real month values in Ingresos vs Gastos and the advisory (S10)', async () => {
    mockApi({
      summary: nested(1000, 200, 800, {
        month: { income: 1000, spent: 1250, remaining: -250 },
      }),
    });
    renderDashboard();
    expect(await screen.findByText('Ingresos vs Gastos')).toBeTruthy();
    expect(screen.getByText('100% usado')).toBeTruthy();
    expect(screen.getByText('Ingresos: US$ 1,000.00')).toBeTruthy();
    expect(screen.getByText('Gastos: US$ 1,250.00')).toBeTruthy();
    expect(screen.getByText('Estás gastando más de lo que ingresas este mes.')).toBeTruthy();
  });

  it('labels fallback plan values as plan when the backend has no real month block (S10)', async () => {
    mockApi({ summary: nested(1000, 600, 400) });
    renderDashboard();
    expect(await screen.findByText('Ingresos (plan)')).toBeTruthy();
    expect(screen.getByText('Gastos (plan)')).toBeTruthy();
    expect(screen.getByText('Ingresos vs Gastos (plan)')).toBeTruthy();
  });

  it('lowers the hero amount as real spending grows', async () => {
    mockApi({
      summary: nested(1000, 600, 400, {
        month: { income: 1000, spent: 250, remaining: 750 },
      }),
    });
    renderDashboard();
    expect(await screen.findByText('+US$ 750.00')).toBeTruthy();
  });

  it('keeps the overspent state when real month remaining is negative (S6)', async () => {
    mockApi({
      summary: nested(1000, 600, 400, {
        month: { income: 1000, spent: 1250, remaining: -250 },
      }),
    });
    renderDashboard();
    expect(await screen.findByText('Te pasaste este mes')).toBeTruthy();
    expect(screen.getByText('US$ -250.00')).toBeTruthy();
  });

  it('renders very large amounts', async () => {
    mockApi({ summary: nested(9999999999.99, 123456789.5, 9876543210.49) });
    renderDashboard();
    expect(await screen.findByText('+US$ 9,876,543,210.49')).toBeTruthy();
    expect(screen.getByText('1%')).toBeTruthy();
  });

  it('follows the calendar month in the header and the recent movements query (S5)', async () => {
    Object.assign(mockCurrent, { todayISO: '2026-10-31', month: '2026-10', year: 2026, monthNumber: 10, day: 31 });
    mockApi({ summary: nested(2000, 500, 1500), transactions: [] });
    const { rerender } = renderDashboard();
    expect(await screen.findByText('Octubre 2026')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/transactions', { params: { year: 2026, month: 10 } });

    Object.assign(mockCurrent, { todayISO: '2026-11-01', month: '2026-11', year: 2026, monthNumber: 11, day: 1 });
    rerender(dashUi());

    expect(await screen.findByText('Noviembre 2026')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/transactions', { params: { year: 2026, month: 11 } });
  });
});
