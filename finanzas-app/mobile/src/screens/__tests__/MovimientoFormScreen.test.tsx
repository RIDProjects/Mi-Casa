import { Alert } from 'react-native';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../theme/ThemeContext';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));

jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
import { AxiosError } from 'axios';
import { listOps, resetOutboxForTests } from '../../offline/outbox';
import { markOffline, resetConnectivityForTests } from '../../offline/connectivity';
import MovimientoFormScreen from '../MovimientoFormScreen';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
import { transactionsService } from '../../services/transactions.service';
import { todayLocalISO } from '../../utils/dates';

const mockGoBack = jest.fn();
let mockParams: any = undefined;
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
  useRoute: () => ({ params: mockParams }),
}));
jest.mock('../../services/transactions.service', () => ({
  transactionsService: { create: jest.fn(), update: jest.fn() },
}));

jest.mock('../../services/budget.service', () => ({ budgetService: { getCurrent: jest.fn() } }));
jest.mock('../../services/summary.service', () => ({
  summaryService: { get: jest.fn(), getBudgetSpending: jest.fn() },
}));
jest.mock('../../services/household-expenses.service', () => ({
  householdExpensesService: { getMonth: jest.fn() },
}));
import { budgetService } from '../../services/budget.service';
import { summaryService } from '../../services/summary.service';
import { householdExpensesService } from '../../services/household-expenses.service';

const budgetSvc = budgetService as jest.Mocked<typeof budgetService>;
const summarySvc = summaryService as jest.Mocked<typeof summaryService>;
const householdSvc = householdExpensesService as jest.Mocked<typeof householdExpensesService>;

const svc = transactionsService as jest.Mocked<typeof transactionsService>;

const existing = {
  id: 't3', tipo: 'gasto', concepto: 'Supermercado', categoria: 'Comida', monto: '350.50',
  metodoPago: 'tarjeta', nombreTarjeta: 'Visa', fecha: '2026-10-05T00:00:00.000Z', notas: 'Semanal',
};

let client: QueryClient;
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.spyOn(client, 'invalidateQueries');
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <MovimientoFormScreen />
      </ThemeProvider>
    </QueryClientProvider>,
  );
};

const submitLabel = 'Registrar movimiento';

// The amount is typed on the on-screen keypad.
const typeAmount = (value: string) => {
  for (const ch of value) {
    fireEvent.press(screen.getByLabelText(ch === ',' ? 'Coma' : `Tecla ${ch}`));
  }
};

describe('MovimientoFormScreen', () => {
  let alert: jest.SpyInstance;
  beforeEach(async () => {
    jest.clearAllMocks();
    await resetOutboxForTests();
    resetConnectivityForTests();
    mockParams = undefined;
    budgetSvc.getCurrent.mockRejectedValue(new Error('no budget'));
    summarySvc.get.mockRejectedValue(new Error('x'));
    summarySvc.getBudgetSpending.mockRejectedValue(new Error('x'));
    householdSvc.getMonth.mockRejectedValue(new Error('x'));
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => alert.mockRestore());

  it('tells the user when to use Gastos del hogar instead', () => {
    renderScreen();
    expect(screen.getByText(/Para cualquier ingreso o gasto/)).toBeTruthy();
    expect(screen.getByText(/usa Gastos del hogar en Más/)).toBeTruthy();
  });

  it('defaults to an expense dated today (local)', () => {
    renderScreen();
    expect(screen.getByDisplayValue(todayLocalISO())).toBeTruthy();
    expect(screen.getByText('Categoría')).toBeTruthy();
  });

  it('creates an expense with the right payload and invalidates the queries', async () => {
    svc.create.mockResolvedValue({} as any);
    renderScreen();
    fireEvent.changeText(screen.getByLabelText('Concepto'), '  Almuerzo  ');
    typeAmount('12,50');
    fireEvent.press(screen.getByText('Transporte'));
    fireEvent.changeText(screen.getByLabelText('Fecha'), '2026-10-09');
    fireEvent.changeText(screen.getByLabelText('Notas (opcional)'), ' con amigos ');
    fireEvent.press(screen.getByText(submitLabel));
    await waitFor(() => expect(svc.create).toHaveBeenCalled());
    expect(svc.create).toHaveBeenCalledWith({
      id: expect.stringMatching(UUID_RE),
      tipo: 'gasto',
      concepto: 'Almuerzo',
      categoria: 'Transporte',
      monto: 12.5,
      metodoPago: 'efectivo',
      nombreTarjeta: '',
      fecha: '2026-10-09',
      notas: 'con amigos',
    });
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
    expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['transactions'] });
    expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['summary'] });
  });

  it('creates an income without a category', async () => {
    svc.create.mockResolvedValue({} as any);
    renderScreen();
    fireEvent.press(screen.getByText('Ingreso variable'));
    expect(screen.queryByText('Categoría')).toBeNull();
    fireEvent.changeText(screen.getByLabelText('Concepto'), 'Freelance');
    typeAmount('300');
    fireEvent.press(screen.getByText('Transferencia'));
    fireEvent.press(screen.getByText(submitLabel));
    await waitFor(() => expect(svc.create).toHaveBeenCalled());
    expect(svc.create).toHaveBeenCalledWith({
      id: expect.stringMatching(UUID_RE),
      tipo: 'ingreso_variable',
      concepto: 'Freelance',
      categoria: '',
      monto: 300,
      metodoPago: 'transferencia',
      nombreTarjeta: '',
      fecha: todayLocalISO(),
      notas: '',
    });
  });

  it('asks for the card name only when paying by card', async () => {
    svc.create.mockResolvedValue({} as any);
    renderScreen();
    expect(screen.queryByLabelText('Nombre de la tarjeta')).toBeNull();
    fireEvent.press(screen.getByText('Tarjeta'));
    fireEvent.changeText(screen.getByLabelText('Nombre de la tarjeta'), 'Visa');
    fireEvent.changeText(screen.getByLabelText('Concepto'), 'Cine');
    typeAmount('10');
    fireEvent.press(screen.getByText('Familia'));
    fireEvent.press(screen.getByText(submitLabel));
    await waitFor(() => expect(svc.create).toHaveBeenCalled());
    expect(svc.create.mock.calls[0][0]).toMatchObject({ metodoPago: 'tarjeta', nombreTarjeta: 'Visa' });
  });

  it('pre-fills the form when editing and sends PUT', async () => {
    mockParams = { transaction: existing };
    svc.update.mockResolvedValue({} as any);
    renderScreen();
    expect(screen.getByDisplayValue('Supermercado')).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.children).toBe('350,5');
    expect(screen.getByDisplayValue('2026-10-05')).toBeTruthy();
    expect(screen.getByDisplayValue('Visa')).toBeTruthy();
    expect(screen.getByDisplayValue('Semanal')).toBeTruthy();
    fireEvent.changeText(screen.getByDisplayValue('Supermercado'), 'Supermercado Sur');
    fireEvent.press(screen.getByText('Guardar cambios'));
    await waitFor(() => expect(svc.update).toHaveBeenCalled());
    expect(svc.update).toHaveBeenCalledWith('t3', {
      tipo: 'gasto',
      concepto: 'Supermercado Sur',
      categoria: 'Comida',
      monto: 350.5,
      metodoPago: 'tarjeta',
      nombreTarjeta: 'Visa',
      fecha: '2026-10-05',
      notas: 'Semanal',
    });
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
    expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['transactions'] });
  });

  it('shows inline validation errors and does not call the API', () => {
    renderScreen();
    fireEvent.changeText(screen.getByLabelText('Fecha'), '');
    fireEvent.press(screen.getByText(submitLabel));
    expect(screen.getByText('Ingresa el concepto.')).toBeTruthy();
    expect(screen.getByText('El monto debe ser mayor a cero.')).toBeTruthy();
    expect(screen.getByText('Selecciona una categoría.')).toBeTruthy();
    expect(screen.getByText('Ingresa una fecha válida (AAAA-MM-DD).')).toBeTruthy();
    expect(svc.create).not.toHaveBeenCalled();
  });

  it('does not offer Comida for a new expense and points to Compra', () => {
    renderScreen();
    expect(screen.queryByText('Comida')).toBeNull();
    expect(screen.getByText('La comida se registra desde Compra (botón +).')).toBeTruthy();
    expect(screen.getByText('Transporte')).toBeTruthy();
  });

  it('still shows Comida when editing a movement that already has it', () => {
    mockParams = { transaction: existing };
    renderScreen();
    expect(screen.getByText('Comida')).toBeTruthy();
  });

  describe('without a connection', () => {
    const fillExpense = () => {
      fireEvent.changeText(screen.getByLabelText('Concepto'), 'Taxi');
      typeAmount('400');
      fireEvent.press(screen.getByText('Transporte'));
    };

    it('says it will be saved on the phone, and queues instead of sending', async () => {
      markOffline();
      renderScreen();
      fillExpense();
      fireEvent.press(screen.getByText('Guardar en el teléfono'));
      await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
      expect(svc.create).not.toHaveBeenCalled();
      const ops = await listOps();
      expect(ops).toHaveLength(1);
      expect(ops[0]).toMatchObject({ kind: 'transaction', url: '/transactions', userId: 'u1', label: 'Taxi' });
      expect(ops[0].body).toMatchObject({ concepto: 'Taxi', monto: 400, tipo: 'gasto' });
      expect(String(ops[0].body.id)).toMatch(UUID_RE);
      expect(alert).toHaveBeenCalledWith('Guardado en el teléfono', expect.stringContaining('conexión'));
    });

    it('when the request is lost on the way, queues it under the id it already sent', async () => {
      svc.create.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'));
      renderScreen();
      fillExpense();
      fireEvent.press(screen.getByText('Registrar movimiento'));
      await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
      const sentId = (svc.create.mock.calls[0][0] as any).id;
      const ops = await listOps();
      expect(ops).toHaveLength(1);
      expect(ops[0].id).toBe(sentId);
    });

    it('does not queue what the server rejected: the user has to see the error', async () => {
      svc.create.mockRejectedValue(Object.assign(new AxiosError('x', 'ERR_BAD_REQUEST'), { response: { status: 400, data: { message: 'Monto inválido' } } }));
      renderScreen();
      fillExpense();
      fireEvent.press(screen.getByText('Registrar movimiento'));
      await waitFor(() => expect(alert).toHaveBeenCalledWith('Error', 'Monto inválido'));
      expect(await listOps()).toEqual([]);
      expect(mockGoBack).not.toHaveBeenCalled();
    });

    it('editing still needs a connection: nothing is queued', async () => {
      mockParams = { transaction: existing };
      svc.update.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'));
      renderScreen();
      fireEvent.press(screen.getByText('Guardar cambios'));
      await waitFor(() => expect(alert).toHaveBeenCalled());
      expect(await listOps()).toEqual([]);
    });

    it('keeps the usual label while online', () => {
      renderScreen();
      expect(screen.getByText('Registrar movimiento')).toBeTruthy();
      expect(screen.queryByText('Guardar en el teléfono')).toBeNull();
    });
  });

  describe('amount keypad', () => {
    it('shows the typed amount big, 0 when empty, and edits it with the keypad', () => {
      renderScreen();
      expect(screen.getByLabelText('Monto').props.children).toBe('0');
      typeAmount('12,5');
      expect(screen.getByLabelText('Monto').props.children).toBe('12,5');
      fireEvent.press(screen.getByLabelText('Borrar'));
      expect(screen.getByLabelText('Monto').props.children).toBe('12,');
    });

    it('does not accept a second separator or a third decimal', () => {
      renderScreen();
      typeAmount('1,2,345');
      expect(screen.getByLabelText('Monto').props.children).toBe('1,23');
    });

    it('starts from the saved amount when editing', () => {
      mockParams = { transaction: existing };
      renderScreen();
      expect(screen.getByLabelText('Monto').props.children).toBe('350,5');
    });
  });

  describe('budget excess banner', () => {
    const budget: any = {
      id: 'b1', name: 'Presupuesto', rates: undefined, autoDebtLines: [],
      categories: [{ id: 'c1', name: 'Transporte', sortOrder: 1, isDefault: false, expenses: [{ id: 'e1', name: 'Bus', amount: 100, periodicity: 'monthly', currencyCode: null }] }],
    };
    const spending = (spent: number) => ({ month: '2026-12', total: spent, unassigned: 0, categories: [{ categoryId: 'c1', name: 'Transporte', spent }] });

    beforeEach(() => {
      budgetSvc.getCurrent.mockResolvedValue(budget);
      householdSvc.getMonth.mockResolvedValue({ monedaLocal: 'CUP', monedas: [{ code: 'CUP', symbol: '$' }] } as any);
    });

    it('warns, without blocking, when the expense would exceed its category budget', async () => {
      summarySvc.getBudgetSpending.mockResolvedValue(spending(80) as any);
      renderScreen();
      fireEvent.press(screen.getByText('Transporte'));
      typeAmount('50');
      expect(await screen.findByText(/Con este gasto superarías el presupuesto de Transporte por .*30/)).toBeTruthy();
    });

    it('says the budget was already exceeded when it was over before this expense', async () => {
      summarySvc.getBudgetSpending.mockResolvedValue(spending(130) as any);
      renderScreen();
      fireEvent.press(screen.getByText('Transporte'));
      typeAmount('20');
      expect(await screen.findByText(/ya está superado por .*30.*exceso sería de .*50/)).toBeTruthy();
    });

    it('converts an expense in another currency with the house rate before comparing', async () => {
      summarySvc.getBudgetSpending.mockResolvedValue(spending(80) as any);
      householdSvc.getMonth.mockResolvedValue({ monedaLocal: 'CUP', monedas: [{ code: 'CUP', symbol: '$', tasa: 1 }, { code: 'USD', symbol: 'US$', tasa: 10 }] } as any);
      renderScreen();
      fireEvent.press(screen.getByText('Transporte'));
      fireEvent.press(await screen.findByText('USD'));
      typeAmount('5');
      expect(await screen.findByText(/Con este gasto superarías el presupuesto de Transporte por .*30/)).toBeTruthy();
    });

    it('shows no banner for a foreign currency without a known rate', async () => {
      summarySvc.getBudgetSpending.mockResolvedValue(spending(80) as any);
      householdSvc.getMonth.mockResolvedValue({ monedaLocal: 'CUP', monedas: [{ code: 'CUP', symbol: '$', tasa: 1 }, { code: 'USD', symbol: 'US$', tasa: null }] } as any);
      renderScreen();
      fireEvent.press(screen.getByText('Transporte'));
      fireEvent.press(await screen.findByText('USD'));
      typeAmount('500');
      await waitFor(() => expect(summarySvc.getBudgetSpending).toHaveBeenCalled());
      expect(screen.queryByText(/superarías|ya está superado/)).toBeNull();
    });

    it('shows no banner while the expense still fits', async () => {
      summarySvc.getBudgetSpending.mockResolvedValue(spending(10) as any);
      renderScreen();
      fireEvent.press(screen.getByText('Transporte'));
      typeAmount('20');
      await waitFor(() => expect(summarySvc.getBudgetSpending).toHaveBeenCalled());
      expect(screen.queryByText(/superarías|ya está superado/)).toBeNull();
    });
  });

  it.each([[''], ['0'], ['0,00']])('rejects monto %p', (monto) => {
    renderScreen();
    fireEvent.changeText(screen.getByLabelText('Concepto'), 'Algo');
    typeAmount(monto);
    fireEvent.press(screen.getByText('Transporte'));
    fireEvent.press(screen.getByText(submitLabel));
    expect(screen.getByText('El monto debe ser mayor a cero.')).toBeTruthy();
    expect(svc.create).not.toHaveBeenCalled();
  });

  it.each([['2026-02-31'], ['2026-13-01'], ['05/10/2026'], ['2026-1-5']])('rejects fecha %p', (fecha) => {
    renderScreen();
    fireEvent.press(screen.getByText('Ingreso fijo'));
    fireEvent.changeText(screen.getByLabelText('Concepto'), 'Algo');
    typeAmount('10');
    fireEvent.changeText(screen.getByLabelText('Fecha'), fecha);
    fireEvent.press(screen.getByText(submitLabel));
    expect(screen.getByText('Ingresa una fecha válida (AAAA-MM-DD).')).toBeTruthy();
    expect(svc.create).not.toHaveBeenCalled();
  });

  it('shows an alert on a server error and keeps the form', async () => {
    svc.create.mockRejectedValue({ response: { data: { message: ['concepto inválido', 'otro'] } } });
    renderScreen();
    fireEvent.press(screen.getByText('Ingreso fijo'));
    fireEvent.changeText(screen.getByLabelText('Concepto'), 'Sueldo');
    typeAmount('100');
    fireEvent.press(screen.getByText(submitLabel));
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Error', 'concepto inválido, otro'));
    expect(mockGoBack).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('Sueldo')).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.children).toBe('100');
  });
});
