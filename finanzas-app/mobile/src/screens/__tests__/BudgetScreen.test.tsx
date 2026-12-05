import { Alert } from 'react-native';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import BudgetScreen from '../BudgetScreen';
import { ThemeProvider } from '../../theme/ThemeContext';
import apiClient from '../../services/apiClient';
import { enqueue, resetOutboxForTests } from '../../offline/outbox';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('../../services/apiClient', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));

const mockGet = apiClient.get as jest.Mock;
const mockPost = apiClient.post as jest.Mock;
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

const exp = (id: string, amount: number, periodicity: string) => ({
  id, name: id, amount, periodicity, isFixed: true, isCreditCard: false, isAntExpense: false,
});

const budget = (over: any = {}) => ({
  id: 'b1',
  name: 'Hogar',
  year: 2026,
  incomeSources: [
    { id: 'i1', name: 'Sueldo', type: 'salary', amount: 300 },
    { id: 'i2', name: 'Extra', type: 'extras', amount: 100 },
  ],
  categories: [
    { id: 'c1', name: 'Servicios', sortOrder: 0, isDefault: false, expenses: [exp('e1', 300, 'quarterly'), exp('e2', 50, 'monthly')] },
    { id: 'c2', name: 'Seguros', sortOrder: 1, isDefault: false, expenses: [exp('e3', 120, 'annual')] },
  ],
  summary: {
    totalMonthlyIncome: 400,
    totalMonthlyExpenses: 160,
    available: 240,
    alerts: { overBudget: false },
  },
  ...over,
});

let client: QueryClient;
const renderBudget = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.spyOn(client, 'invalidateQueries');
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <BudgetScreen />
      </ThemeProvider>
    </QueryClientProvider>,
  );
};

describe('BudgetScreen', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await resetOutboxForTests();
  });

  it('shows the skeleton while loading', () => {
    mockGet.mockImplementation(() => new Promise(() => {}));
    renderBudget();
    expect(screen.getByTestId('budget-skeleton')).toBeTruthy();
  });

  it('shows the hero, ring and category cards with periodicity converted to monthly', async () => {
    mockGet.mockResolvedValue({ data: [budget()] });
    renderBudget();
    expect(await screen.findByText('Hogar — 2026')).toBeTruthy();
    expect(screen.getAllByText('US$ 160.00').length).toBeGreaterThan(0);
    expect(screen.getByText('40%')).toBeTruthy();
    expect(screen.getByText('US$ 240.00')).toBeTruthy();
    // quarterly 300 -> 100/mes (+ monthly 50) and annual 120 -> 10/mes
    expect(screen.getByText('US$ 150.00/mes')).toBeTruthy();
    expect(screen.getByText('US$ 10.00/mes')).toBeTruthy();
    expect(screen.getByText('2 gastos')).toBeTruthy();
    expect(screen.getByText('1 gasto')).toBeTruthy();
    expect(screen.getByText('94% del total')).toBeTruthy();
    expect(screen.getByText('6% del total')).toBeTruthy();
    expect(screen.queryByText('Los gastos superan los ingresos')).toBeNull();
  });

  it('includes the automatic debt lines in the Deudas category card and the shares', async () => {
    mockGet.mockResolvedValue({
      data: [
        budget({
          categories: [
            { id: 'c1', name: 'Servicios', sortOrder: 0, isDefault: false, expenses: [exp('e1', 100, 'monthly')] },
            { id: 'c2', name: 'Deudas', sortOrder: 1, isDefault: true, expenses: [] },
          ],
          autoDebtLines: [
            { id: 'l1', label: 'Visa', monthlyAmount: 200, balance: 900, estimated: false },
            { id: 'l2', label: 'Hipoteca', monthlyAmount: 100, balance: 5000, estimated: true },
          ],
        }),
      ],
    });
    renderBudget();
    expect(await screen.findByText('US$ 300.00/mes')).toBeTruthy();
    expect(screen.getByText('2 gastos')).toBeTruthy();
    expect(screen.getByText('75% del total')).toBeTruthy();
    expect(screen.getByText('25% del total')).toBeTruthy();
  });

  it("formats amounts in the house's local currency instead of assuming USD", async () => {
    mockGet.mockImplementation((url: string) =>
      Promise.resolve({ data: url === '/summary' ? { localCurrency: 'CUP' } : [budget()] }),
    );
    renderBudget();
    expect(await screen.findByText('150.00 CUP/mes')).toBeTruthy();
    expect(screen.queryByText('US$ 150.00/mes')).toBeNull();
  });

  it('warns when lines were left out because their currency has no rate', async () => {
    const b = budget();
    mockGet.mockResolvedValue({ data: [{ ...b, summary: { ...b.summary, missingRates: ['EUR'] } }] });
    renderBudget();
    expect(await screen.findByText(/Sin tasa de cambio para EUR/)).toBeTruthy();
  });

  it('converts weekly expenses (factor 12/52) to monthly', async () => {
    mockGet.mockResolvedValue({
      data: [budget({ categories: [{ id: 'c1', name: 'Comida', sortOrder: 0, isDefault: false, expenses: [exp('e1', 60, 'weekly')] }] })],
    });
    renderBudget();
    // 60 / (12/52) = 260
    expect(await screen.findByText('US$ 260.00/mes')).toBeTruthy();
  });

  it('warns when over budget and caps the ring at 100%', async () => {
    mockGet.mockResolvedValue({
      data: [budget({ summary: { totalMonthlyIncome: 100, totalMonthlyExpenses: 250, available: -150, alerts: { overBudget: true } } })],
    });
    renderBudget();
    expect(await screen.findByText('Los gastos superan los ingresos')).toBeTruthy();
    expect(screen.getByText('100%')).toBeTruthy();
    expect(screen.getByText('US$ -150.00')).toBeTruthy();
  });

  it('shows the empty state when there is no active budget', async () => {
    mockGet.mockResolvedValue({ data: [] });
    renderBudget();
    expect(await screen.findByText('Sin presupuesto activo')).toBeTruthy();
  });

  it('shows an error state and retries', async () => {
    mockGet.mockRejectedValue(new Error('boom'));
    renderBudget();
    expect(await screen.findByText('Algo salió mal', {}, { timeout: 4000 })).toBeTruthy();
    const before = mockGet.mock.calls.length;
    mockGet.mockResolvedValue({ data: [budget()] });
    fireEvent.press(screen.getByText('Reintentar'));
    await waitFor(() => expect(mockGet.mock.calls.length).toBeGreaterThan(before));
    expect(await screen.findByText('Hogar — 2026')).toBeTruthy();
    expect(screen.queryByText('Algo salió mal')).toBeNull();
  });

  it('opens the income sources screen from the Ingresos card', async () => {
    mockGet.mockResolvedValue({ data: [budget()] });
    renderBudget();
    expect(await screen.findByText('Ingresos')).toBeTruthy();
    expect(screen.getByText('2 fuentes')).toBeTruthy();
    fireEvent.press(screen.getByText('Ingresos'));
    expect(mockNavigate).toHaveBeenCalledWith('IncomeSources');
  });

  it('opens the category detail when a category card is tapped', async () => {
    mockGet.mockResolvedValue({ data: [budget()] });
    renderBudget();
    fireEvent.press(await screen.findByText('Seguros'));
    expect(mockNavigate).toHaveBeenCalledWith('CategoryDetail', { categoryId: 'c2' });
  });

  it('lists the budget lines saved without a connection as pending', async () => {
    mockGet.mockResolvedValue({ data: [budget()] });
    await enqueue({ id: 'q1', userId: 'u1', kind: 'budget-expense', url: '/x', body: { id: 'q1' }, label: 'Cine pendiente' });
    renderBudget();
    expect(await screen.findByText('Cine pendiente')).toBeTruthy();
    expect(screen.getByText('Pendiente')).toBeTruthy();
  });

  it('validates the new category name without calling the API', async () => {
    mockGet.mockResolvedValue({ data: [budget()] });
    renderBudget();
    await screen.findByText('Servicios');
    fireEvent.press(screen.getByText('Nueva categoría'));
    fireEvent.press(screen.getByText('Guardar'));
    expect(await screen.findByText('Ingresa un nombre.')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('creates a category and invalidates the budget and summary queries', async () => {
    mockGet.mockResolvedValue({ data: [budget()] });
    mockPost.mockResolvedValue({ data: {} });
    renderBudget();
    await screen.findByText('Servicios');
    fireEvent.press(screen.getByText('Nueva categoría'));
    fireEvent.changeText(screen.getByLabelText('Nombre de la categoría'), ' Transporte ');
    fireEvent.press(screen.getByText('Guardar'));
    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/budget/b1/categories', { name: 'Transporte', id: expect.any(String) }));
    await waitFor(() => {
      expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['budget'] });
      expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['summary'] });
    });
  });

  it('keeps the form and alerts when the server rejects the category', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockGet.mockResolvedValue({ data: [budget()] });
    mockPost.mockRejectedValue({ response: { data: { message: 'Nombre duplicado' } } });
    renderBudget();
    await screen.findByText('Servicios');
    fireEvent.press(screen.getByText('Nueva categoría'));
    fireEvent.changeText(screen.getByLabelText('Nombre de la categoría'), 'Casa');
    fireEvent.press(screen.getByText('Guardar'));
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Error', 'Nombre duplicado'));
    expect(screen.getByLabelText('Nombre de la categoría').props.value).toBe('Casa');
  });

  it('does not offer to add a category when there is no budget', async () => {
    mockGet.mockResolvedValue({ data: [] });
    renderBudget();
    await screen.findByText('Sin presupuesto activo');
    expect(screen.queryByText('Nueva categoría')).toBeNull();
  });

  describe('plan financiero', () => {
    const plan = {
      rule: '50-30-20',
      fiTarget: 60000,
      minMonthlyInvestment: 80,
      emergencyFundTarget: 960,
      entertainmentBudget: 120,
      fixedExpensesCap: 200,
    };
    const withPlan = (p: any) => budget({ summary: { ...budget().summary, plan: p } });

    it('shows the plan values when the budget has a plan', async () => {
      mockGet.mockResolvedValue({ data: [withPlan(plan)] });
      renderBudget();
      expect(await screen.findByText('Plan financiero')).toBeTruthy();
      expect(screen.getByText('Meta FI')).toBeTruthy();
      expect(screen.getByText('US$ 60,000.00')).toBeTruthy();
      expect(screen.getByText('Inversión mín./mes')).toBeTruthy();
      expect(screen.getByText('US$ 80.00')).toBeTruthy();
      expect(screen.getByText('Fondo de emergencia')).toBeTruthy();
      expect(screen.getByText('US$ 960.00')).toBeTruthy();
      expect(screen.getByText('Ocio/mes')).toBeTruthy();
      expect(screen.getByText('US$ 120.00')).toBeTruthy();
      expect(screen.getByText('Tope gastos fijos')).toBeTruthy();
      expect(screen.getByText('US$ 200.00')).toBeTruthy();
    });

    it('hides the plan card when there is no plan', async () => {
      mockGet.mockResolvedValue({ data: [withPlan(null)] });
      renderBudget();
      await screen.findByText('Servicios');
      expect(screen.queryByText('Plan financiero')).toBeNull();
      expect(screen.queryByText('Editar parámetros')).toBeNull();
    });

    it('opens the parameters modal from the edit button', async () => {
      mockGet.mockResolvedValue({ data: [withPlan(plan)] });
      renderBudget();
      fireEvent.press(await screen.findByText('Editar parámetros'));
      expect(screen.getByLabelText('Meta FI (× ingreso mensual)').props.value).toBe('150');
      expect(screen.getByText('Restablecer valores')).toBeTruthy();
    });
  });

  describe('real spend per category (design 04)', () => {
    const spending = (over: any = {}) => ({
      month: '2026-11',
      categories: [
        { categoryId: 'c1', name: 'Servicios', spent: 180 },
        { categoryId: 'c2', name: 'Seguros', spent: 2 },
      ],
      unassigned: 0,
      total: 182,
      ...over,
    });
    const serve = (sp: any) =>
      mockGet.mockImplementation((url: string) =>
        Promise.resolve({ data: url.includes('budget-spending') ? sp : [budget()] }),
      );

    it('shows the month income with what was spent and what is free', async () => {
      serve(spending());
      renderBudget();
      expect(await screen.findByText('Ingreso del mes')).toBeTruthy();
      // The income also appears in the Ingresos card, so it is expected at least once.
      expect(screen.getAllByText('US$ 400.00').length).toBeGreaterThan(0);
      expect(screen.getByText(/US\$ 182\.00 gastados/)).toBeTruthy();
      expect(screen.getByText(/US\$ 218\.00 libres/)).toBeTruthy();
    });

    it('shows each category as spent of budgeted with its percentage, the over-budget one first and flagged', async () => {
      serve(spending());
      renderBudget();
      await screen.findByText('Ingreso del mes');
      const rows = screen.getAllByText(/ de US\$ /);
      expect(rows[0].props.children).toBe('US$ 180.00 de US$ 150.00');
      expect(rows[1].props.children).toBe('US$ 2.00 de US$ 10.00');
      expect(screen.getByTestId('budget-pct-c1').props.children).toBe('120%');
      expect(screen.getByTestId('budget-over-c1')).toBeTruthy();
      expect(screen.getByTestId('budget-pct-c2').props.children).toBe('20%');
      expect(screen.queryByTestId('budget-over-c2')).toBeNull();
    });

    it('lists the spend that matches no budget category', async () => {
      serve(spending({ unassigned: 40, total: 222 }));
      renderBudget();
      expect(await screen.findByText('Sin categoría de presupuesto')).toBeTruthy();
      expect(screen.getByText('US$ 40.00')).toBeTruthy();
    });

    it('keeps the budget-only view when the spend data is not available', async () => {
      serve('not-a-spending-payload');
      renderBudget();
      expect(await screen.findByText('94% del total')).toBeTruthy();
      expect(screen.queryByText('Ingreso del mes')).toBeNull();
    });
  });
});
