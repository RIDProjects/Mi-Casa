import { Alert } from 'react-native';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ShoppingListScreen from '../expenses/ShoppingListScreen';
import { ThemeProvider } from '../../theme/ThemeContext';
import { purchasesService } from '../../services/purchases.service';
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
jest.mock('../../services/purchases.service', () => ({
  purchasesService: {
    getLists: jest.fn(),
    createList: jest.fn(),
    addItem: jest.fn(),
    updateItem: jest.fn(),
    deleteItem: jest.fn(),
  },
}));
jest.mock('../../services/household-expenses.service', () => ({
  householdExpensesService: { getMonth: jest.fn() },
}));

const mockGetLists = purchasesService.getLists as jest.Mock;
const mockAddItem = purchasesService.addItem as jest.Mock;
const mockCreateList = purchasesService.createList as jest.Mock;
const mockGetMonth = householdExpensesService.getMonth as jest.Mock;

const now = new Date();
const monthName = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

const item = (id: string, name: string, quantity: number, unitPrice: number, lugar: string | null) => ({
  id, name, quantity, unitPrice, lugar, currency: 'USD', status: 'pending', createdAt: '', updatedAt: '',
});

const list = (items: any[]) => ({
  id: 'l1', name: monthName, description: null, budget: 0, localCurrencyCode: 'USD', items, createdAt: '', updatedAt: '',
});

const mockCurrent = {
  todayISO: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
  month: monthName,
  year: now.getFullYear(),
  monthNumber: now.getMonth() + 1,
  day: now.getDate(),
};
const initialCurrent = { ...mockCurrent };
jest.mock('../../hooks/useCurrentDate', () => ({ useCurrentDate: () => mockCurrent }));

let shopClient: QueryClient;
const shopUi = () => (
  <QueryClientProvider client={shopClient}>
    <ThemeProvider>
      <ShoppingListScreen />
    </ThemeProvider>
  </QueryClientProvider>
);
const renderShopping = () => {
  shopClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(shopUi());
};

describe('ShoppingListScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockCurrent, initialCurrent);
    mockGetMonth.mockResolvedValue({ monedaLocal: 'USD' });
  });

  it('shows the skeleton while loading', () => {
    mockGetLists.mockImplementation(() => new Promise(() => {}));
    renderShopping();
    expect(screen.getByTestId('shopping-skeleton')).toBeTruthy();
  });

  it('shows items grouped by store with subtotals and the grand total', async () => {
    mockGetLists.mockResolvedValue([
      list([item('i1', 'Arroz', 2, 3, 'Mercado'), item('i2', 'Frijoles', 1, 4.5, 'Mercado'), item('i3', 'Jabón', 3, 1, null)]),
    ]);
    renderShopping();
    expect(await screen.findByText('Arroz')).toBeTruthy();
    expect(screen.getByText('Total de la compra')).toBeTruthy();
    expect(screen.getByText('US$ 13.50')).toBeTruthy();
    expect(screen.getByText('3 ítems')).toBeTruthy();
    expect(screen.getByText('Mercado')).toBeTruthy();
    expect(screen.getByText('US$ 10.50')).toBeTruthy();
    expect(screen.getByText('Sin especificar')).toBeTruthy();
    expect(screen.getByText('2 × US$ 3.00')).toBeTruthy();
    expect(screen.getByText('US$ 6.00')).toBeTruthy();
  });

  it('opens the expense registry', async () => {
    mockGetLists.mockResolvedValue([list([item('i1', 'Arroz', 1, 3, 'Mercado')])]);
    renderShopping();
    await screen.findByText('Arroz');
    fireEvent.press(screen.getByText('Ver gastos'));
    expect(mockNavigate).toHaveBeenCalledWith('ExpenseRegistry');
  });

  it('shows the empty state when the list has no items', async () => {
    mockGetLists.mockResolvedValue([]);
    renderShopping();
    expect(await screen.findByText('Lista vacía')).toBeTruthy();
    expect(screen.getByText('0 ítems')).toBeTruthy();
  });

  it('rejects an empty product without calling the API', async () => {
    mockGetLists.mockResolvedValue([]);
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    renderShopping();
    await screen.findByText('Lista vacía');
    fireEvent.press(screen.getByText('Agregar'));
    expect(alertSpy).toHaveBeenCalledWith('Falta el producto', 'Ingresa el nombre del producto.');
    expect(mockAddItem).not.toHaveBeenCalled();
  });

  it('rejects an invalid price without calling the API', async () => {
    mockGetLists.mockResolvedValue([]);
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    renderShopping();
    await screen.findByText('Lista vacía');
    fireEvent.changeText(screen.getByPlaceholderText('Producto'), 'Leche');
    fireEvent.press(screen.getByText('Agregar'));
    expect(alertSpy).toHaveBeenCalledWith('Precio inválido', 'Ingresa un precio mayor a cero.');
    expect(mockAddItem).not.toHaveBeenCalled();
  });

  it('creates the monthly list and adds the item', async () => {
    mockGetLists.mockResolvedValue([]);
    mockCreateList.mockResolvedValue({ id: 'new' });
    mockAddItem.mockResolvedValue({});
    renderShopping();
    await screen.findByText('Lista vacía');
    await waitFor(() => expect(mockGetMonth).toHaveBeenCalled());
    fireEvent.changeText(screen.getByPlaceholderText('Producto'), 'Leche');
    fireEvent.changeText(screen.getByPlaceholderText('Precio USD'), '2,5');
    fireEvent.press(screen.getByText('Agregar'));
    await waitFor(() => expect(mockAddItem).toHaveBeenCalled());
    expect(mockCreateList).toHaveBeenCalledWith({ name: monthName });
    expect(mockAddItem.mock.calls[0][0]).toBe('new');
    expect(mockAddItem.mock.calls[0][1]).toMatchObject({ name: 'Leche', quantity: 1, unitPrice: 2.5 });
  });

  it('lets the user pick the currency of the new item instead of forcing the local one', async () => {
    mockGetMonth.mockResolvedValue({
      monedaLocal: 'USD',
      monedas: [{ code: 'USD', symbol: '$' }, { code: 'CUP', symbol: 'CUP$' }],
    });
    mockGetLists.mockResolvedValue([list([item('i1', 'Arroz', 2, 3, 'Mercado')])]);
    mockAddItem.mockResolvedValue({});
    renderShopping();
    fireEvent.press(await screen.findByText('CUP'));
    fireEvent.changeText(screen.getByPlaceholderText('Producto'), 'Chorizo');
    fireEvent.changeText(screen.getByPlaceholderText('Precio CUP'), '1860');
    fireEvent.press(screen.getByText('Agregar'));
    await waitFor(() => expect(mockAddItem).toHaveBeenCalled());
    expect(mockAddItem.mock.calls[0][1]).toMatchObject({ name: 'Chorizo', unitPrice: 1860, currency: 'CUP' });
  });

  it('offers the currencies already used by the items even when the house list is missing', async () => {
    mockGetMonth.mockResolvedValue({ monedaLocal: 'USD' });
    mockGetLists.mockResolvedValue([list([{ ...item('i1', 'Chorizo', 1, 1860, 'Mercado'), currency: 'CUP' }])]);
    mockAddItem.mockResolvedValue({});
    renderShopping();
    fireEvent.press(await screen.findByText('CUP'));
    fireEvent.changeText(screen.getByPlaceholderText('Producto'), 'Papas');
    fireEvent.changeText(screen.getByPlaceholderText('Precio CUP'), '2430');
    fireEvent.press(screen.getByText('Agregar'));
    await waitFor(() => expect(mockAddItem).toHaveBeenCalled());
    expect(mockAddItem.mock.calls[0][1]).toMatchObject({ currency: 'CUP' });
  });

  it('keeps the totals and budget cards inside the scrollable list', async () => {
    mockGetLists.mockResolvedValue([list([item('i1', 'Arroz', 2, 3, 'Mercado')])]);
    renderShopping();
    const total = await screen.findByText('Total de la compra');
    let node: any = total;
    let inScroll = false;
    while (node) {
      if (node.type === 'RCTScrollView') inScroll = true;
      node = node.parent;
    }
    expect(inScroll).toBe(true);
  });

  it('warns when items were left out of the totals because their currency has no rate', async () => {
    mockGetLists.mockResolvedValue([
      { ...list([item('i1', 'Arroz', 2, 3, 'Mercado')]), summary: { total: 6, budget: 150, remaining: 144, status: '', purchased: 0, pending: 1, count: 1, missingRates: ['CUP'] } },
    ]);
    renderShopping();
    expect(await screen.findByText(/Sin tasa de cambio para CUP/)).toBeTruthy();
  });

  it('switches to edit mode when an item is tapped', async () => {
    mockGetLists.mockResolvedValue([list([item('i1', 'Arroz', 2, 3, 'Mercado')])]);
    renderShopping();
    fireEvent.press(await screen.findByText('Arroz'));
    expect(screen.getByText('Editando producto')).toBeTruthy();
    expect(screen.getByText('Guardar')).toBeTruthy();
    expect(screen.getByDisplayValue('Arroz')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Cancelar edición'));
    expect(screen.queryByText('Editando producto')).toBeNull();
  });

  it('shows an error state and retries', async () => {
    mockGetLists.mockRejectedValue(new Error('boom'));
    renderShopping();
    expect(await screen.findByText('Algo salió mal', {}, { timeout: 4000 })).toBeTruthy();
    const before = mockGetLists.mock.calls.length;
    mockGetLists.mockResolvedValue([list([item('i1', 'Arroz', 1, 3, 'Mercado')])]);
    fireEvent.press(screen.getByText('Reintentar'));
    await waitFor(() => expect(mockGetLists.mock.calls.length).toBeGreaterThan(before));
    expect(await screen.findByText('Arroz')).toBeTruthy();
  });

  describe('month budget', () => {
    const withBudget = (budget: number, remaining: number | null) => ({
      ...list([item('i1', 'Arroz', 2, 3, 'Mercado')]),
      budget,
      budgetSynced: true,
      summary: { total: 6, budget, remaining, status: 'ok', purchased: 0, pending: 1, count: 1 },
    });

    it('shows the budget and what remains when the budget is defined', async () => {
      mockGetLists.mockResolvedValue([withBudget(200, 194)]);
      renderShopping();
      expect(await screen.findByText('Presupuesto')).toBeTruthy();
      expect(screen.getByText('US$ 200.00')).toBeTruthy();
      expect(screen.getByText('Restante')).toBeTruthy();
      expect(screen.getByText('US$ 194.00')).toBeTruthy();
      expect(screen.queryByText(/Define «Presupuesto compra»/)).toBeNull();
    });

    it('shows a hint when there is no budget', async () => {
      mockGetLists.mockResolvedValue([list([item('i1', 'Arroz', 2, 3, 'Mercado')])]);
      renderShopping();
      expect(await screen.findByText('Define «Presupuesto compra» en Presupuesto → Comida.')).toBeTruthy();
      expect(screen.queryByText('Restante')).toBeNull();
    });
  });

  it('follows the calendar month when it changes while the screen stays open (S5)', async () => {
    const october = { ...list([item('i1', 'Arroz', 2, 3, 'Mercado')]), name: '2026-10' };
    const november = { ...list([item('i2', 'Leche', 1, 2, 'Mercado')]), name: '2026-11' };
    mockGetLists.mockResolvedValue([october, november] as any);
    Object.assign(mockCurrent, { todayISO: '2026-10-31', month: '2026-10', year: 2026, monthNumber: 10, day: 31 });
    const { rerender } = renderShopping();
    expect(await screen.findByText('Arroz')).toBeTruthy();
    expect(screen.queryByText('Leche')).toBeNull();

    Object.assign(mockCurrent, { todayISO: '2026-11-01', month: '2026-11', year: 2026, monthNumber: 11, day: 1 });
    rerender(shopUi());

    expect(await screen.findByText('Leche')).toBeTruthy();
    expect(screen.queryByText('Arroz')).toBeNull();
    expect(mockGetMonth).toHaveBeenCalledWith('2026-11');
  });
});
