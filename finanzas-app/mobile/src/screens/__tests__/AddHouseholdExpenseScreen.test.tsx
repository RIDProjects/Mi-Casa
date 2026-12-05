import { Alert } from 'react-native';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AddHouseholdExpenseScreen from '../expenses/AddHouseholdExpenseScreen';
import { ThemeProvider } from '../../theme/ThemeContext';
import { householdExpensesService } from '../../services/household-expenses.service';
import { yesterdayLocalISO } from '../../utils/dates';
import { AxiosError } from 'axios';
import { listOps, resetOutboxForTests } from '../../offline/outbox';
import { markOffline, resetConnectivityForTests } from '../../offline/connectivity';

jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
const mockGoBack = jest.fn();
const mockSetOptions = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack, setOptions: mockSetOptions }),
  useRoute: () => ({ params: undefined }),
}));
jest.mock('../../services/household-expenses.service', () => ({
  householdExpensesService: { getMonth: jest.fn(), create: jest.fn(), update: jest.fn() },
}));

jest.mock('../../services/purchases.service', () => ({
  purchasesService: { getLists: jest.fn().mockResolvedValue([]), createList: jest.fn(), addItem: jest.fn() },
}));

const mockGetMonth = householdExpensesService.getMonth as jest.Mock;
const mockCreate = householdExpensesService.create as jest.Mock;

const renderForm = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <AddHouseholdExpenseScreen />
      </ThemeProvider>
    </QueryClientProvider>,
  );
};

const openSalida = async () => {
  fireEvent.press(await screen.findByText('Salida'));
};

describe('AddHouseholdExpenseScreen', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await resetOutboxForTests();
    resetConnectivityForTests();
    mockGetMonth.mockResolvedValue({
      monedaLocal: 'USD',
      monedas: [{ code: 'USD', symbol: '$' }, { code: 'CUP', symbol: '₱' }],
    });
  });

  describe('Salida without a connection', () => {
    const fill = async () => {
      renderForm();
      await openSalida();
      await screen.findByText('CUP');
      fireEvent.changeText(screen.getByPlaceholderText('Ej: Cena afuera, Uber...'), 'Cena');
      fireEvent.changeText(screen.getByPlaceholderText('0.00'), '10');
    };

    it('saves on the phone and queues it when it already knows it is offline', async () => {
      markOffline();
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      await fill();
      fireEvent.press(screen.getByText('Guardar en el teléfono'));
      await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
      expect(mockCreate).not.toHaveBeenCalled();
      const [op] = await listOps();
      expect(op).toMatchObject({ kind: 'household-expense', url: '/household-expenses', userId: 'u1', label: 'Cena' });
      expect(op.body).toMatchObject({ descripcion: 'Cena', monto: 10 });
      expect(String(op.body.id)).toMatch(UUID_RE);
      expect(alertSpy).toHaveBeenCalledWith('Guardado en el teléfono', expect.stringContaining('conexión'));
    });

    it('queues under the id it already sent when the request is lost on the way', async () => {
      mockCreate.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'));
      jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      await fill();
      fireEvent.press(screen.getByText('Guardar salida'));
      await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
      const sentId = mockCreate.mock.calls[0][0].id;
      expect(String(sentId)).toMatch(UUID_RE);
      expect((await listOps()).map((o) => o.id)).toEqual([sentId]);
    });

    it('online it sends with an id and keeps the usual label', async () => {
      mockCreate.mockResolvedValue({});
      await fill();
      expect(screen.queryByText('Guardar en el teléfono')).toBeNull();
      fireEvent.press(screen.getByText('Guardar salida'));
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(String(mockCreate.mock.calls[0][0].id)).toMatch(UUID_RE);
      expect(await listOps()).toEqual([]);
    });
  });

  it('opens on Mercado: a purchase form titled Registrar compra', async () => {
    renderForm();
    expect(await screen.findByText('Tienda o lugar')).toBeTruthy();
    expect(screen.getByText('Guardar compra')).toBeTruthy();
    expect(screen.queryByText('Descripción')).toBeNull();
    expect(mockSetOptions).toHaveBeenLastCalledWith({ title: 'Registrar compra' });
  });

  it('switching to Salida shows the outing form, retitled, with no category picker', async () => {
    renderForm();
    await openSalida();
    expect(screen.getByText('Descripción')).toBeTruthy();
    expect(screen.getByText('Monto')).toBeTruthy();
    expect(screen.getByText('Lugar (opcional)')).toBeTruthy();
    expect(await screen.findByText('CUP')).toBeTruthy();
    expect(screen.getByText('USD')).toBeTruthy();
    expect(screen.queryByText('Categoría')).toBeNull();
    expect(screen.queryByText('Comida')).toBeNull();
    expect(screen.getByText('Guardar salida')).toBeTruthy();
    expect(mockSetOptions).toHaveBeenLastCalledWith({ title: 'Registrar salida' });
  });

  it('tells the user when to use Movimiento instead', async () => {
    renderForm();
    await openSalida();
    expect(await screen.findByText(/Para cualquier otro gasto o ingreso, usa Movimiento con el botón \+/)).toBeTruthy();
  });

  it('rejects an empty description without calling the mutation', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    renderForm();
    await openSalida();
    await screen.findByText('CUP');
    fireEvent.press(screen.getByText('Guardar salida'));
    expect(alertSpy).toHaveBeenCalledWith('Falta la descripción', 'Ingresa una descripción del gasto.');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('rejects an invalid amount without calling the mutation', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    renderForm();
    await openSalida();
    await screen.findByText('CUP');
    fireEvent.changeText(screen.getByPlaceholderText('Ej: Cena afuera, Uber...'), 'Uber');
    fireEvent.changeText(screen.getByPlaceholderText('0.00'), '0');
    fireEvent.press(screen.getByText('Guardar salida'));
    expect(alertSpy).toHaveBeenCalledWith('Monto inválido', 'Ingresa un monto mayor a cero.');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('submits a valid outing with the picked currency, always as Salidas, then goes back', async () => {
    mockCreate.mockResolvedValue({});
    renderForm();
    await openSalida();
    fireEvent.press(await screen.findByText('CUP'));
    fireEvent.changeText(screen.getByPlaceholderText('Ej: Cena afuera, Uber...'), '  Uber  ');
    fireEvent.changeText(screen.getByPlaceholderText('0.00'), '12,5');
    fireEvent.press(screen.getByText('Guardar salida'));
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(mockCreate.mock.calls[0][0]).toMatchObject({
      descripcion: 'Uber',
      monto: 12.5,
      moneda: 'CUP',
      categoria: 'Salidas',
    });
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
  });

  it('sends the note of the outing when filled and omits it when empty', async () => {
    mockCreate.mockResolvedValue({});
    renderForm();
    await openSalida();
    await screen.findByText('CUP');
    fireEvent.changeText(screen.getByPlaceholderText('Ej: Cena afuera, Uber...'), 'Cena');
    fireEvent.changeText(screen.getByPlaceholderText('0.00'), '10');
    fireEvent.changeText(screen.getByLabelText('Nota (opcional)'), '  cumple de Ana  ');
    fireEvent.press(screen.getByText('Guardar salida'));
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(mockCreate.mock.calls[0][0].notas).toBe('cumple de Ana');
  });

  it('lets the user pick the date of the outing: today by default, yesterday, or another day', async () => {
    mockCreate.mockResolvedValue({});
    renderForm();
    await openSalida();
    await screen.findByText('CUP');
    fireEvent.changeText(screen.getByPlaceholderText('Ej: Cena afuera, Uber...'), 'Cena');
    fireEvent.changeText(screen.getByPlaceholderText('0.00'), '10');
    fireEvent.press(screen.getByText('Ayer'));
    fireEvent.press(screen.getByText('Guardar salida'));
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    const sent = mockCreate.mock.calls[0][0];
    expect(sent.fecha).toBe(yesterdayLocalISO());
    expect(sent.mes).toBe(yesterdayLocalISO().slice(0, 7));
  });

  it('accepts a typed date for "Otra" and rejects a future or malformed one', async () => {
    mockCreate.mockResolvedValue({});
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    renderForm();
    await openSalida();
    await screen.findByText('CUP');
    fireEvent.changeText(screen.getByPlaceholderText('Ej: Cena afuera, Uber...'), 'Cena');
    fireEvent.changeText(screen.getByPlaceholderText('0.00'), '10');
    fireEvent.press(screen.getByText('Otra'));
    fireEvent.changeText(screen.getByLabelText('Fecha (AAAA-MM-DD)'), '2999-01-01');
    fireEvent.press(screen.getByText('Guardar salida'));
    expect(alertSpy).toHaveBeenCalledWith('Fecha inválida', expect.any(String));
    expect(mockCreate).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText('Fecha (AAAA-MM-DD)'), '2026-01-05');
    fireEvent.press(screen.getByText('Guardar salida'));
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(mockCreate.mock.calls[0][0]).toMatchObject({ fecha: '2026-01-05', mes: '2026-01' });
  });

  it('cancel goes back', async () => {
    renderForm();
    await openSalida();
    await screen.findByText('CUP');
    fireEvent.press(screen.getByText('Cancelar'));
    expect(mockGoBack).toHaveBeenCalled();
  });
  describe('Salidas budget warning', () => {
    const budgetMonth = (total: number) => ({
      monedaLocal: 'USD',
      monedas: [{ code: 'USD', symbol: '$' }],
      outings: { items: [], total, budget: 120, remaining: 120 - total, exceeded: total > 120 },
    });

    it('converts an outing in another currency with its rate before comparing it with the budget', async () => {
      mockGetMonth.mockResolvedValue({
        monedaLocal: 'CUP',
        monedas: [{ code: 'CUP', symbol: '$', tasa: 1 }, { code: 'USD', symbol: 'US$', tasa: 985 }],
        outings: { items: [], total: 5000, budget: 6000, remaining: 1000, exceeded: false },
      });
      renderForm();
      await openSalida();
      fireEvent.press(await screen.findByText('USD'));
      fireEvent.changeText(screen.getByPlaceholderText('Ej: Cena afuera, Uber...'), 'Cena');
      fireEvent.changeText(screen.getByPlaceholderText('0.00'), '2');
      // 2 USD = 1,970 CUP: 5,000 + 1,970 - 6,000 = 970 over
      expect(screen.getByText(/Con esta salida superarías el presupuesto por 970\.00 CUP/)).toBeTruthy();
    });

    it('shows no warning for another currency when its rate is unknown', async () => {
      mockGetMonth.mockResolvedValue({
        monedaLocal: 'CUP',
        monedas: [{ code: 'CUP', symbol: '$', tasa: 1 }, { code: 'USD', symbol: 'US$', tasa: null }],
        outings: { items: [], total: 5990, budget: 6000, remaining: 10, exceeded: false },
      });
      renderForm();
      await openSalida();
      fireEvent.press(await screen.findByText('USD'));
      fireEvent.changeText(screen.getByPlaceholderText('0.00'), '50');
      expect(screen.queryByText(/superarías el presupuesto/)).toBeNull();
    });

    it('says the budget was already exceeded and how much the month would be over after this outing', async () => {
      mockGetMonth.mockResolvedValue(budgetMonth(130));
      renderForm();
      await openSalida();
      await screen.findByText('USD');
      fireEvent.changeText(screen.getByPlaceholderText('Ej: Cena afuera, Uber...'), 'Cena');
      fireEvent.changeText(screen.getByPlaceholderText('0.00'), '38');
      expect(screen.getByText(/ya está superado por US\$ 10\.00/)).toBeTruthy();
      expect(screen.getByText(/el exceso sería de US\$ 48\.00/)).toBeTruthy();
      expect(screen.queryByText(/Con esta salida superarías/)).toBeNull();
    });

    it('warns live with the exceed amount but still saves, then alerts with budgetWarning', async () => {
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      mockGetMonth.mockResolvedValue(budgetMonth(100));
      mockCreate.mockResolvedValue({ budgetWarning: { budget: 120, spent: 138, exceededBy: 18 } });
      renderForm();
      await openSalida();
      await screen.findByText('USD');
      fireEvent.changeText(screen.getByPlaceholderText('Ej: Cena afuera, Uber...'), 'Cena');
      expect(screen.queryByText(/Con esta salida superarías el presupuesto/)).toBeNull();
      fireEvent.changeText(screen.getByPlaceholderText('0.00'), '38');
      expect(screen.getByText(/Con esta salida superarías el presupuesto/)).toBeTruthy();
      expect(screen.getByText(/US\$ 18\.00/)).toBeTruthy();
      fireEvent.press(screen.getByText('Guardar salida'));
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
      expect(alertSpy).toHaveBeenCalledWith('Presupuesto de salidas superado', expect.stringContaining('US$ 18.00'));
    });
  });
});
