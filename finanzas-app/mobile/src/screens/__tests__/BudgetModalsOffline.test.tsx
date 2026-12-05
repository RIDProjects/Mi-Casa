import { Alert } from 'react-native';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import { ThemeProvider } from '../../theme/ThemeContext';
import IncomeFormModal from '../budget/IncomeFormModal';
import CategoryNameModal from '../budget/CategoryNameModal';
import ExpenseFormModal from '../budget/ExpenseFormModal';
import { budgetService } from '../../services/budget.service';
import { listOps, resetOutboxForTests } from '../../offline/outbox';
import { markOffline, resetConnectivityForTests } from '../../offline/connectivity';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
jest.mock('../../services/budget.service', () => ({
  budgetService: { addIncome: jest.fn(), addCategory: jest.fn(), addExpense: jest.fn() },
}));

const svc = budgetService as jest.Mocked<typeof budgetService>;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const wrap = (ui: React.ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>{ui}</ThemeProvider>
    </QueryClientProvider>,
  );
};

const cases = [
  {
    name: 'income',
    kind: 'budget-income',
    url: '/budget/b1/income',
    label: 'Sueldo',
    method: () => svc.addIncome as jest.Mock,
    sentBody: (m: jest.Mock) => m.mock.calls[0][1],
    ui: (onClose: () => void) => <IncomeFormModal visible budgetId="b1" localCurrency="CUP" onClose={onClose} />,
    fill: () => {
      fireEvent.changeText(screen.getByLabelText('Nombre del ingreso'), 'Sueldo');
      fireEvent.changeText(screen.getByLabelText('Monto mensual'), '500');
    },
    body: { name: 'Sueldo', amount: 500 },
  },
  {
    name: 'category',
    kind: 'budget-category',
    url: '/budget/b1/categories',
    label: 'Transporte',
    method: () => svc.addCategory as jest.Mock,
    sentBody: (m: jest.Mock) => m.mock.calls[0][1],
    ui: (onClose: () => void) => <CategoryNameModal visible budgetId="b1" onClose={onClose} />,
    fill: () => fireEvent.changeText(screen.getByLabelText('Nombre de la categoría'), 'Transporte'),
    body: { name: 'Transporte' },
  },
  {
    name: 'expense',
    kind: 'budget-expense',
    url: '/budget/categories/c1/expenses',
    label: 'Cine',
    method: () => svc.addExpense as jest.Mock,
    sentBody: (m: jest.Mock) => m.mock.calls[0][1],
    ui: (onClose: () => void) => <ExpenseFormModal visible categoryId="c1" localCurrency="CUP" onClose={onClose} />,
    fill: () => {
      fireEvent.changeText(screen.getByLabelText('Nombre del gasto'), 'Cine');
      fireEvent.changeText(screen.getByLabelText('Monto'), '20');
    },
    body: { name: 'Cine', amount: 20 },
  },
];

describe.each(cases)('budget $name without a connection', (c) => {
  let alert: jest.SpyInstance;
  const onClose = jest.fn();
  beforeEach(async () => {
    jest.clearAllMocks();
    await resetOutboxForTests();
    resetConnectivityForTests();
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => alert.mockRestore());

  it('online it sends the line with an id and keeps the usual label', async () => {
    c.method().mockResolvedValue({} as any);
    wrap(c.ui(onClose));
    expect(screen.queryByText('Guardar en el teléfono')).toBeNull();
    c.fill();
    fireEvent.press(screen.getByText('Guardar'));
    await waitFor(() => expect(c.method()).toHaveBeenCalled());
    expect(String(c.sentBody(c.method()).id)).toMatch(UUID_RE);
    expect(await listOps()).toEqual([]);
  });

  it('queues it on the phone when it already knows it is offline', async () => {
    markOffline();
    wrap(c.ui(onClose));
    c.fill();
    fireEvent.press(screen.getByText('Guardar en el teléfono'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(c.method()).not.toHaveBeenCalled();
    const [op] = await listOps();
    expect(op).toMatchObject({ kind: c.kind, url: c.url, userId: 'u1', label: c.label });
    expect(op.body).toMatchObject(c.body);
    expect(String(op.body.id)).toMatch(UUID_RE);
    expect(alert).toHaveBeenCalledWith('Guardado en el teléfono', expect.stringContaining('conexión'));
  });

  it('queues under the id it already sent when the request is lost on the way', async () => {
    c.method().mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'));
    wrap(c.ui(onClose));
    c.fill();
    fireEvent.press(screen.getByText('Guardar'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const sentId = c.sentBody(c.method()).id;
    expect((await listOps()).map((o) => o.id)).toEqual([sentId]);
  });
});
