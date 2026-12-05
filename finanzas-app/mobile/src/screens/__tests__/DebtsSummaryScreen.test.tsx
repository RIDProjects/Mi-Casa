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

import { AxiosError } from 'axios';
import { enqueue, listOps, resetOutboxForTests } from '../../offline/outbox';
import { markOffline, resetConnectivityForTests } from '../../offline/connectivity';

jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
import DebtsSummaryScreen from '../debts/DebtsSummaryScreen';
import { debtsService } from '../../services/debts.service';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));
jest.mock('../../services/debts.service', () => ({
  debtsService: { getAll: jest.fn(), getSummary: jest.fn(), getOffset: jest.fn(), markAsPaid: jest.fn(), delete: jest.fn(), addPayment: jest.fn() },
}));

jest.mock('../../services/summary.service', () => ({ summaryService: { getDebtHealth: jest.fn() } }));
import { summaryService } from '../../services/summary.service';

const healthSvc = summaryService as jest.Mocked<typeof summaryService>;
const health = (over: any = {}) => ({
  status: 'bien', debtToIncomePercent: 14, monthlyIncome: 1000, monthlyDebtService: 140, available: 300,
  extraPayment: 100, totalBalance: 900, monthsToPayoff: 6, horizon: 'corto', feasible: true, lines: [], ...over,
});

const svc = debtsService as jest.Mocked<typeof debtsService>;

const debt = (over: any = {}) => ({
  id: 'd1', personName: 'Juan', amount: 100, type: 'they_owe_me', isPaid: false, createdAt: '', updatedAt: '', ...over,
});

let client: QueryClient;
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.spyOn(client, 'invalidateQueries');
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <DebtsSummaryScreen />
      </ThemeProvider>
    </QueryClientProvider>,
  );
};

describe('DebtsSummaryScreen', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await resetOutboxForTests();
    resetConnectivityForTests();
    svc.getOffset.mockResolvedValue({ owedToMe: 0, items: [], totalCovered: 0, totalPending: 0, remainingPool: 0 });
    healthSvc.getDebtHealth.mockResolvedValue(null);
  });

  describe('abonos (partial payments)', () => {
    const owed = (over: any = {}) => debt({ id: 'a', personName: 'Alba', amount: 700, type: 'i_owe', priority: 'alta', paidAmount: 300, progress: 30, ...over });
    const load = (d: any) => {
      svc.getAll.mockResolvedValue([d]);
      svc.getSummary.mockResolvedValue({ totalTheyOweMe: 0, totalIOwe: Number(d.amount), balance: -Number(d.amount) });
    };

    it('shows how much of a debt has been paid', async () => {
      load(owed());
      renderScreen();
      expect(await screen.findByText('30% pagado · abonado US$ 300.00')).toBeTruthy();
    });

    it('shows nothing about payments on a debt without abonos', async () => {
      load(owed({ paidAmount: 0, progress: 0 }));
      renderScreen();
      await screen.findByText('Alba');
      expect(screen.queryByText(/% pagado/)).toBeNull();
    });

    it('registers an abono from the card and refreshes the lists', async () => {
      load(owed());
      svc.addPayment.mockResolvedValue({} as any);
      renderScreen();
      fireEvent.press(await screen.findByLabelText('Abonar a la deuda de Alba'));
      fireEvent.changeText(screen.getByLabelText('Monto del abono'), '150,5');
      fireEvent.press(screen.getByText('Guardar abono'));
      await waitFor(() => expect(svc.addPayment).toHaveBeenCalledWith('a', 150.5, expect.stringMatching(UUID_RE)));
      expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['debts'] });
      expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['debt-health'] });
    });

    it('lists what was saved without a connection as pending', async () => {
      load(owed());
      await enqueue({ id: 'p1', userId: 'u1', kind: 'debt-payment', url: '/debts/a/payments', body: { id: 'p1' }, label: 'Abono a Alba' });
      renderScreen();
      expect(await screen.findByText('Abono a Alba')).toBeTruthy();
      expect(screen.getByText('Pendiente')).toBeTruthy();
    });

    it('without a connection the abono is saved on the phone and queued under its own id', async () => {
      load(owed());
      markOffline();
      renderScreen();
      fireEvent.press(await screen.findByLabelText('Abonar a la deuda de Alba'));
      fireEvent.changeText(screen.getByLabelText('Monto del abono'), '150');
      fireEvent.press(screen.getByText('Guardar abono'));
      await waitFor(async () => expect(await listOps()).toHaveLength(1));
      expect(svc.addPayment).not.toHaveBeenCalled();
      const [op] = await listOps();
      expect(op).toMatchObject({ kind: 'debt-payment', url: '/debts/a/payments', userId: 'u1' });
      expect(op.label).toContain('Alba');
      expect(op.body).toMatchObject({ amount: 150 });
      expect(String(op.body.id)).toMatch(UUID_RE);
    });

    it('a lost answer queues the abono under the id it already sent', async () => {
      load(owed());
      svc.addPayment.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'));
      renderScreen();
      fireEvent.press(await screen.findByLabelText('Abonar a la deuda de Alba'));
      fireEvent.changeText(screen.getByLabelText('Monto del abono'), '150');
      fireEvent.press(screen.getByText('Guardar abono'));
      await waitFor(async () => expect(await listOps()).toHaveLength(1));
      expect((await listOps())[0].id).toBe(svc.addPayment.mock.calls[0][2]);
    });

    it('rejects an empty abono or one bigger than what is owed, without calling the service', async () => {
      load(owed());
      renderScreen();
      fireEvent.press(await screen.findByLabelText('Abonar a la deuda de Alba'));
      fireEvent.press(screen.getByText('Guardar abono'));
      expect(screen.getByText('Ingresa un monto mayor a cero.')).toBeTruthy();
      fireEvent.changeText(screen.getByLabelText('Monto del abono'), '700.01');
      fireEvent.press(screen.getByText('Guardar abono'));
      expect(screen.getByText('No puede ser mayor que lo que se debe (US$ 700.00).')).toBeTruthy();
      expect(svc.addPayment).not.toHaveBeenCalled();
    });

    it('does not offer Abonar on a debt that is already paid', async () => {
      svc.getAll.mockResolvedValue([debt({ id: 'p', personName: 'Pablo', amount: 0, type: 'i_owe', isPaid: true })]);
      svc.getSummary.mockResolvedValue({ totalTheyOweMe: 0, totalIOwe: 0, balance: 0 });
      renderScreen();
      await screen.findByText('Pablo');
      expect(screen.queryByLabelText('Abonar a la deuda de Pablo')).toBeNull();
    });
  });

  it('shows the debt-health verdict under the summary when there are debts', async () => {
    svc.getAll.mockResolvedValue([debt({ id: 'a', personName: 'Alba', amount: 100, type: 'i_owe' })]);
    svc.getSummary.mockResolvedValue({ totalTheyOweMe: 0, totalIOwe: 100, balance: -100 });
    healthSvc.getDebtHealth.mockResolvedValue(health({ status: 'riesgo' }) as any);
    renderScreen();
    expect(await screen.findByText('Tus deudas están en riesgo')).toBeTruthy();
  });

  it('shows no verdict when the backend has none or there are no debts', async () => {
    svc.getAll.mockResolvedValue([debt({ id: 'a', personName: 'Alba', amount: 100, type: 'i_owe' })]);
    svc.getSummary.mockResolvedValue({ totalTheyOweMe: 0, totalIOwe: 100, balance: -100 });
    healthSvc.getDebtHealth.mockResolvedValue(health({ status: 'sin_deudas' }) as any);
    renderScreen();
    await screen.findByText('Alba');
    expect(screen.queryByText('Vas bien con tus deudas')).toBeNull();
    expect(screen.queryByText('Tus deudas están en riesgo')).toBeNull();
  });

  it('shows the priority and coverage of each debt I owe and what passes to the budget', async () => {
    svc.getAll.mockResolvedValue([
      debt({ id: 'o', personName: 'Luis', amount: 200 }),
      debt({ id: 'a', personName: 'Alba', amount: 100, type: 'i_owe', priority: 'alta' }),
      debt({ id: 'b', personName: 'Beto', amount: 150, type: 'i_owe', priority: 'media' }),
      debt({ id: 'c', personName: 'Cata', amount: 80, type: 'i_owe', priority: 'baja' }),
    ]);
    svc.getSummary.mockResolvedValue({ totalTheyOweMe: 200, totalIOwe: 330, balance: -130 });
    svc.getOffset.mockResolvedValue({
      owedToMe: 200,
      items: [
        { id: 'a', label: 'Alba', priority: 'alta', amount: 100, covered: 100, pending: 0, status: 'cubierta' },
        { id: 'b', label: 'Beto', priority: 'media', amount: 150, covered: 100, pending: 50, status: 'parcial' },
        { id: 'c', label: 'Cata', priority: 'baja', amount: 80, covered: 0, pending: 80, status: 'pendiente' },
      ],
      totalCovered: 200,
      totalPending: 130,
      remainingPool: 0,
    });
    renderScreen();

    expect(await screen.findByText('Alba')).toBeTruthy();
    expect(screen.getByText('Prioridad alta')).toBeTruthy();
    expect(screen.getByText('Prioridad media')).toBeTruthy();
    expect(screen.getByText('Prioridad baja')).toBeTruthy();
    expect(screen.getByText('Cubierta')).toBeTruthy();
    expect(screen.getByText('Parcial · faltan US$ 50.00')).toBeTruthy();
    expect(screen.getByText('Pendiente')).toBeTruthy();
    expect(screen.getByText('Pasa al presupuesto')).toBeTruthy();
    expect(screen.getByText('US$ 130.00')).toBeTruthy();
  });

  it('lists the debts I owe by priority, highest first', async () => {
    svc.getAll.mockResolvedValue([
      debt({ id: 'c', personName: 'Cata', amount: 80, type: 'i_owe', priority: 'baja' }),
      debt({ id: 'a', personName: 'Alba', amount: 100, type: 'i_owe', priority: 'alta' }),
      debt({ id: 'b', personName: 'Beto', amount: 150, type: 'i_owe', priority: 'media' }),
    ]);
    svc.getSummary.mockResolvedValue({ totalTheyOweMe: 0, totalIOwe: 330, balance: -330 });
    renderScreen();

    await screen.findByText('Alba');
    // getAllByText returns the matches in tree order, so this is the order on screen.
    const names = screen.getAllByText(/^(Alba|Beto|Cata)$/).map((n) => n.props.children);
    expect(names).toEqual(['Alba', 'Beto', 'Cata']);
  });

  it('shows the skeleton while loading', () => {
    svc.getAll.mockImplementation(() => new Promise(() => {}));
    svc.getSummary.mockImplementation(() => new Promise(() => {}));
    renderScreen();
    expect(screen.getByTestId('debts-skeleton')).toBeTruthy();
  });

  it('shows the error state and retries the debts query', async () => {
    svc.getAll.mockRejectedValueOnce(new Error('boom'));
    svc.getSummary.mockResolvedValue({ totalTheyOweMe: 0, totalIOwe: 0, balance: 0 });
    renderScreen();
    expect(await screen.findByText('Algo salió mal')).toBeTruthy();
    svc.getAll.mockResolvedValue([debt()]);
    fireEvent.press(screen.getByText('Reintentar'));
    expect(await screen.findByText('Juan')).toBeTruthy();
    expect(svc.getAll).toHaveBeenCalledTimes(2);
  });

  it('shows the empty state when there are no debts', async () => {
    svc.getAll.mockResolvedValue([]);
    svc.getSummary.mockResolvedValue({ totalTheyOweMe: 0, totalIOwe: 0, balance: 0 });
    renderScreen();
    expect(await screen.findByText('Sin deudas registradas')).toBeTruthy();
    expect(screen.getByText('Saldo neto')).toBeTruthy();
  });

  it('shows the net balance, section totals, debt rows and paid history', async () => {
    svc.getAll.mockResolvedValue([
      debt({ id: 'a', personName: 'Juan', amount: 100, note: 'Prestamo' }),
      debt({ id: 'b', personName: 'Luis', amount: 50, type: 'i_owe' }),
      debt({ id: 'c', personName: 'Marta', amount: 50, isPaid: true }),
    ]);
    svc.getSummary.mockResolvedValue({ totalTheyOweMe: 100, totalIOwe: 50, balance: 50 });
    renderScreen();
    expect(await screen.findByText('+US$ 50.00')).toBeTruthy();
    expect(screen.getByText('+US$ 100.00')).toBeTruthy();
    expect(screen.getByText('-US$ 50.00')).toBeTruthy();
    expect(screen.getByText('Juan')).toBeTruthy();
    expect(screen.getByText('+ US$ 100.00')).toBeTruthy();
    expect(screen.getByText('Prestamo')).toBeTruthy();
    expect(screen.getByText('- US$ 50.00')).toBeTruthy();
    expect(screen.getByText('Historial pagadas (1)')).toBeTruthy();
    expect(screen.getByText('Marta')).toBeTruthy();
    expect(screen.getByText('Me debía')).toBeTruthy();
    expect(screen.getByText('25%')).toBeTruthy();
  });

  it('falls back to the computed totals when the summary is missing and shows empty sections', async () => {
    svc.getAll.mockResolvedValue([debt({ amount: 30 })]);
    svc.getSummary.mockResolvedValue(undefined as any);
    renderScreen();
    expect((await screen.findAllByText('+US$ 30.00')).length).toBe(2);
    expect(screen.getByText('No debes dinero a nadie')).toBeTruthy();
  });

  it('navigates to the add form from the action bar and to edit from a card', async () => {
    svc.getAll.mockResolvedValue([debt()]);
    svc.getSummary.mockResolvedValue({ totalTheyOweMe: 100, totalIOwe: 0, balance: 100 });
    renderScreen();
    await screen.findByText('Juan');
    fireEvent.press(screen.getByText('Registrar deuda'));
    expect(mockNavigate).toHaveBeenCalledWith('AddDebt', {});
    fireEvent.press(screen.getByText('Juan'));
    expect(mockNavigate).toHaveBeenCalledWith('AddDebt', { debtId: 'd1' });
  });

  it('asks for confirmation before marking a debt as paid, then calls the mutation', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    svc.getAll.mockResolvedValue([debt()]);
    svc.getSummary.mockResolvedValue({ totalTheyOweMe: 100, totalIOwe: 0, balance: 100 });
    svc.markAsPaid.mockResolvedValue(debt({ isPaid: true }) as any);
    renderScreen();
    await screen.findByText('Juan');
    fireEvent.press(screen.getByLabelText('Marcar como pagada la deuda de Juan'), { stopPropagation: jest.fn() });
    expect(alert).toHaveBeenCalledWith('Marcar como pagada', '¿Confirmar que Juan te pagó?', expect.any(Array));
    expect(svc.markAsPaid).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0][2] as any[];
    buttons.find((b) => b.text === 'Confirmar').onPress();
    await waitFor(() => expect(svc.markAsPaid).toHaveBeenCalledWith('d1'));
    alert.mockRestore();
  });
});
