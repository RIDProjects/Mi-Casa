import { render, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ExpenseRegistryScreen from '../expenses/ExpenseRegistryScreen';
import { ThemeProvider } from '../../theme/ThemeContext';
import { householdExpensesService } from '../../services/household-expenses.service';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));
jest.mock('../../services/household-expenses.service', () => ({
  householdExpensesService: { getMonth: jest.fn(), delete: jest.fn() },
}));

const mockGetMonth = householdExpensesService.getMonth as jest.Mock;

const mockCurrent = { todayISO: '2026-10-31', month: '2026-10', year: 2026, monthNumber: 10, day: 31 };
const initialCurrent = { ...mockCurrent };
jest.mock('../../hooks/useCurrentDate', () => ({ useCurrentDate: () => mockCurrent }));

const month = (over: any = {}) => ({
  month: '2026-10',
  monedaLocal: 'USD',
  comprasMercado: [
    { fecha: '2026-10-03', descripcion: 'Compras en Mercado Central', categoria: 'Comida', lugar: 'Mercado Central', totalLocal: 100, totalCUP: 100 },
  ],
  salidas: [
    { id: 's1', fecha: '2026-10-05', descripcion: 'Cena afuera', categoria: 'Salidas', monto: 50, moneda: 'USD', montoLocal: 50, tasaCambio: 1, montoCUP: 50, lugar: 'Restaurante X', mes: '2026-10', createdAt: '' },
  ],
  resumenCategoria: [
    { categoria: 'Salidas', totalCUP: 50 },
    { categoria: 'Comida', totalCUP: 100 },
  ],
  totalCompras: 100,
  totalSalidas: 50,
  total: 150,
  unconvertedItems: 0,
  ...over,
});

let registryClient: QueryClient;
const registryUi = () => (
  <QueryClientProvider client={registryClient}>
    <ThemeProvider>
      <ExpenseRegistryScreen />
    </ThemeProvider>
  </QueryClientProvider>
);
const renderRegistry = () => {
  registryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(registryUi());
};

describe('ExpenseRegistryScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockCurrent, initialCurrent);
  });

  it('shows the skeleton while loading', () => {
    mockGetMonth.mockImplementation(() => new Promise(() => {}));
    renderRegistry();
    expect(screen.getByTestId('expenses-skeleton')).toBeTruthy();
  });

  it('shows the month totals, category breakdown and both kinds of rows', async () => {
    mockGetMonth.mockResolvedValue(month());
    renderRegistry();
    expect(await screen.findByText('-US$ 150.00')).toBeTruthy();
    expect(screen.getByText('Total gastos del mes')).toBeTruthy();
    expect(screen.getAllByText('US$ 100.00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('US$ 50.00').length).toBeGreaterThan(0);
    expect(screen.getByText('Registros')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('Gastos por categoría')).toBeTruthy();
    expect(screen.getByText('67%')).toBeTruthy();
    expect(screen.getByText('33%')).toBeTruthy();
    expect(screen.getByText('Cena afuera')).toBeTruthy();
    expect(screen.getByText('-US$ 50.00')).toBeTruthy();
    expect(screen.getByText('Compras en Mercado Central')).toBeTruthy();
    expect(screen.getByText('-US$ 100.00')).toBeTruthy();
    expect(screen.getByText('Mercado')).toBeTruthy();
    expect(screen.queryByText(/no tienen tasa de cambio/)).toBeNull();
  });

  it('warns about items without exchange rate', async () => {
    mockGetMonth.mockResolvedValue(month({ unconvertedItems: 2 }));
    renderRegistry();
    expect(await screen.findByText(/no tienen tasa de cambio/)).toBeTruthy();
  });

  it('only manual expenses are editable and open the form with their id', async () => {
    mockGetMonth.mockResolvedValue(month());
    renderRegistry();
    fireEvent.press(await screen.findByText('Cena afuera'));
    expect(mockNavigate).toHaveBeenCalledWith('AddHouseholdExpense', { expenseId: 's1' });
    mockNavigate.mockClear();
    fireEvent.press(screen.getByText('Compras en Mercado Central'));
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('the add button opens an empty form', async () => {
    mockGetMonth.mockResolvedValue(month());
    renderRegistry();
    fireEvent.press(await screen.findByText('Registrar compra o salida'));
    expect(mockNavigate).toHaveBeenCalledWith('AddHouseholdExpense', undefined);
  });

  it('navigates to the previous month and refetches it', async () => {
    mockGetMonth.mockResolvedValue(month());
    renderRegistry();
    await screen.findByText('Cena afuera');
    const first = mockGetMonth.mock.calls[0][0];
    fireEvent.press(screen.getByLabelText('Mes anterior'));
    await waitFor(() => expect(mockGetMonth.mock.calls.some(([m]) => m !== first)).toBe(true));
  });

  it('shows the empty state when the month has no records', async () => {
    mockGetMonth.mockResolvedValue(month({ comprasMercado: [], salidas: [], resumenCategoria: [], total: 0, totalCompras: 0, totalSalidas: 0 }));
    renderRegistry();
    expect(await screen.findByText('Sin gastos')).toBeTruthy();
    expect(screen.queryByText('Gastos por categoría')).toBeNull();
  });

  it('shows an error state and retries', async () => {
    mockGetMonth.mockRejectedValue(new Error('boom'));
    renderRegistry();
    expect(await screen.findByText('Algo salió mal', {}, { timeout: 4000 })).toBeTruthy();
    const before = mockGetMonth.mock.calls.length;
    mockGetMonth.mockResolvedValue(month());
    fireEvent.press(screen.getByText('Reintentar'));
    await waitFor(() => expect(mockGetMonth.mock.calls.length).toBeGreaterThan(before));
    expect(await screen.findByText('Cena afuera')).toBeTruthy();
    expect(screen.queryByText('Algo salió mal')).toBeNull();
  });
  describe('Mercado / Salidas sections', () => {
    const outing = { id: 's1', fecha: '2026-10-05', descripcion: 'Cena afuera', categoria: 'Salidas', monto: 50, moneda: 'USD', montoLocal: 50, tasaCambio: 1, montoCUP: 50, lugar: null, mes: '2026-10', createdAt: '' };
    const split = (outings: any) =>
      month({
        salidas: [outing],
        totalSalidas: 50,
        total: 150,
        outings: { items: [outing], total: 50, budget: null, remaining: null, exceeded: false, ...outings },
        otros: { items: [], total: 0 },
      });

    it('renders only the Salidas section, with no Otros gastos section or summary row', async () => {
      mockGetMonth.mockResolvedValue(split({ budget: 120, remaining: 70 }));
      renderRegistry();
      const salidas = await screen.findByTestId('section-salidas');
      expect(within(salidas).getByText('Cena afuera')).toBeTruthy();
      expect(screen.queryByTestId('section-otros')).toBeNull();
      expect(screen.queryByText('Otros gastos')).toBeNull();
      expect(screen.getByText('Compras')).toBeTruthy();
      expect(screen.getByText('TOTAL')).toBeTruthy();
      expect(screen.getByText('Te quedan US$ 70.00')).toBeTruthy();
      expect(screen.getByTestId('outings-budget-bar')).toBeTruthy();
      expect(screen.queryByTestId('outings-exceeded-alert')).toBeNull();
    });

    it('shows a danger alert and "Te pasaste por" when exceeded', async () => {
      mockGetMonth.mockResolvedValue(split({ total: 138, budget: 120, remaining: -18, exceeded: true }));
      renderRegistry();
      expect(await screen.findByTestId('outings-exceeded-alert')).toBeTruthy();
      expect(screen.getAllByText('Te pasaste por US$ 18.00').length).toBeGreaterThan(0);
      expect(screen.getByText('Puedes seguir registrando.')).toBeTruthy();
    });

    it('shows no bar and a hint when there is no budget', async () => {
      mockGetMonth.mockResolvedValue(split({ budget: null }));
      renderRegistry();
      expect(await screen.findByText(/Salidas.*Comida.*Presupuesto/)).toBeTruthy();
      expect(screen.queryByTestId('outings-budget-bar')).toBeNull();
      expect(screen.queryByTestId('outings-exceeded-alert')).toBeNull();
    });
  });

  describe('current month rollover (S5)', () => {
    const setMonth = (year: number, monthNumber: number, day: number) => {
      const m = String(monthNumber).padStart(2, '0');
      mockCurrent.todayISO = `${year}-${m}-${String(day).padStart(2, '0')}`;
      mockCurrent.month = `${year}-${m}`;
      mockCurrent.year = year;
      mockCurrent.monthNumber = monthNumber;
      mockCurrent.day = day;
    };

    it('follows the new month when the calendar month changes while the screen stays open', async () => {
      setMonth(2026, 10, 31);
      mockGetMonth.mockResolvedValue(month());
      const { rerender } = renderRegistry();
      await waitFor(() => expect(mockGetMonth).toHaveBeenCalledWith('2026-10'));
      expect(await screen.findByText('Octubre')).toBeTruthy();

      setMonth(2026, 11, 1);
      rerender(registryUi());

      await waitFor(() => expect(mockGetMonth).toHaveBeenCalledWith('2026-11'));
      expect(await screen.findByText('Noviembre')).toBeTruthy();
    });

    it('keeps the month the user navigated to after the calendar month changes', async () => {
      setMonth(2026, 10, 31);
      mockGetMonth.mockResolvedValue(month());
      const { rerender } = renderRegistry();
      expect(await screen.findByText('Octubre')).toBeTruthy();
      fireEvent.press(screen.getByLabelText('Mes anterior'));
      await waitFor(() => expect(mockGetMonth).toHaveBeenCalledWith('2026-09'));
      expect(await screen.findByText('Septiembre')).toBeTruthy();

      setMonth(2026, 11, 1);
      rerender(registryUi());

      expect(screen.getByText('Septiembre')).toBeTruthy();
      expect(mockGetMonth).not.toHaveBeenCalledWith('2026-11');
    });
  });
});
