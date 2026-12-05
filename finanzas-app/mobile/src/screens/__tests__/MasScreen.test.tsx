import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MasScreen, { MAS_GROUPS } from '../MasScreen';
import { ThemeProvider } from '../../theme/ThemeContext';
import { enqueue, resetOutboxForTests } from '../../offline/outbox';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
let mockUser: Record<string, unknown> = { name: 'Ana Pérez' };
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));

jest.mock('../../services/netWorth.service', () => ({ netWorthService: { getOverview: jest.fn() } }));
jest.mock('../../services/emergencyFund.service', () => ({ emergencyFundService: { getCoverage: jest.fn() } }));
jest.mock('../../services/summary.service', () => ({
  summaryService: { get: jest.fn().mockResolvedValue({ currency: 'CUP' }), getUpcomingBills: jest.fn() },
}));
import { netWorthService } from '../../services/netWorth.service';
import { emergencyFundService } from '../../services/emergencyFund.service';
import { summaryService } from '../../services/summary.service';

const nw = netWorthService as jest.Mocked<typeof netWorthService>;
const ef = emergencyFundService as jest.Mocked<typeof emergencyFundService>;
const sm = summaryService as jest.Mocked<typeof summaryService>;

const renderHub = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider><MasScreen /></ThemeProvider>
    </QueryClientProvider>,
  );
};

describe('MasScreen', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    mockUser = { name: 'Ana Pérez' };
    nw.getOverview.mockReset().mockRejectedValue(new Error('x'));
    ef.getCoverage.mockReset().mockRejectedValue(new Error('x'));
    sm.getUpcomingBills.mockReset().mockResolvedValue([]);
  });

  describe('live values', () => {
    it('shows the net worth, the months covered by the emergency fund and the bills due this week', async () => {
      nw.getOverview.mockResolvedValue({ summary: { netWorth: 12500 }, liabilities: [] } as any);
      ef.getCoverage.mockResolvedValue({ monthsCovered: 2.5, balance: 1, monthlyExpenses: 1, targetMonths: 6, status: 'low' });
      sm.getUpcomingBills.mockResolvedValue([{ daysUntilDue: 2 }, { daysUntilDue: 5 }, { daysUntilDue: 20 }] as any);
      renderHub();
      expect(await screen.findByText(/12.?500/)).toBeTruthy();
      expect(await screen.findByText('2,5 meses')).toBeTruthy();
      expect(await screen.findByText('2 esta semana')).toBeTruthy();
    });

    it('says "1 mes" for a single month and shows nothing when no bill is due this week', async () => {
      ef.getCoverage.mockResolvedValue({ monthsCovered: 1, balance: 1, monthlyExpenses: 1, targetMonths: 6, status: 'critical' });
      sm.getUpcomingBills.mockResolvedValue([{ daysUntilDue: 20 }] as any);
      renderHub();
      expect(await screen.findByText('1 mes')).toBeTruthy();
      expect(screen.queryByText(/esta semana/)).toBeNull();
    });

    it('keeps every entry working when a value cannot be loaded', async () => {
      renderHub();
      await waitFor(() => expect(nw.getOverview).toHaveBeenCalled());
      expect(screen.queryByText(/^\d[\d,]* meses?$/)).toBeNull();
      fireEvent.press(screen.getByLabelText('Patrimonio'));
      expect(mockNavigate).toHaveBeenCalledWith('Patrimonio');
    });

    it('does not ask for the data of a module the edition hides', async () => {
      mockUser = { name: 'Ana', country: 'CU', modules: ['dashboard', 'presupuesto', 'transacciones', 'ahorros', 'fondo-emergencia', 'patrimonio', 'deudas', 'compras', 'registro-gastos', 'notificaciones'] };
      renderHub();
      await waitFor(() => expect(nw.getOverview).toHaveBeenCalled());
      expect(sm.getUpcomingBills).not.toHaveBeenCalled();
    });
  });

  it('opens Sincronización and shows how many records wait on the phone', async () => {
    mockUser = { id: 'u1', name: 'Ana' };
    await resetOutboxForTests();
    await enqueue({ id: 'a', userId: 'u1', kind: 'transaction', url: '/transactions', body: { id: 'a' }, label: 'Taxi' });
    await enqueue({ id: 'b', userId: 'other', kind: 'transaction', url: '/transactions', body: { id: 'b' }, label: 'Ajeno' });
    renderHub();
    expect(await screen.findByText('1 pendiente')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Sincronización'));
    expect(mockNavigate).toHaveBeenCalledWith('Sincronizacion');
    await resetOutboxForTests();
  });

  it('greets the signed-in user and lists every group', () => {
    renderHub();
    expect(screen.getByText('Sesión de Ana Pérez')).toBeTruthy();
    for (const group of MAS_GROUPS) expect(screen.getByText(group.title)).toBeTruthy();
  });

  it.each([
    ['Movimientos', 'Movimientos'],
    ['Metas', 'MetasList'],
    ['Tarjetas de crédito', 'Tarjetas'],
    ['Cuotas', 'Cuotas'],
    ['Fondo de emergencia', 'FondoEmergencia'],
    ['Patrimonio', 'Patrimonio'],
    ['Lista de compras', 'ShoppingList'],
    ['Gastos del hogar', 'ExpenseRegistry'],
    ['Vencimientos', 'Vencimientos'],
    ['Perfil y ajustes', 'Perfil'],
  ])('opens %s', (label, route) => {
    renderHub();
    fireEvent.press(screen.getByLabelText(label));
    expect(mockNavigate).toHaveBeenCalledWith(route);
  });

  it('exposes exactly the eleven destinations (Deudas and Presupuesto are tabs now)', () => {
    expect(MAS_GROUPS.flatMap((g) => g.entries).length).toBe(11);
    expect(MAS_GROUPS.flatMap((g) => g.entries).some((e) => e.label === 'Deudas' || e.label === 'Presupuesto')).toBe(false);
  });

  describe('edition by country', () => {
    const CUBA_MODULES = ['dashboard', 'presupuesto', 'transacciones', 'ahorros', 'fondo-emergencia', 'patrimonio', 'deudas', 'compras', 'registro-gastos', 'notificaciones'];

    it('hides the entries whose module the user does not have', () => {
      mockUser = { name: 'Ana', country: 'CU', modules: CUBA_MODULES };
      renderHub();
      for (const hidden of ['Tarjetas de crédito', 'Cuotas', 'Vencimientos']) {
        expect(screen.queryByLabelText(hidden)).toBeNull();
      }
      for (const kept of ['Movimientos', 'Metas', 'Fondo de emergencia', 'Patrimonio', 'Lista de compras', 'Gastos del hogar', 'Perfil y ajustes']) {
        expect(screen.getByLabelText(kept)).toBeTruthy();
      }
    });

    it('drops a group whose entries are all hidden', () => {
      mockUser = { name: 'Ana', country: 'CU', modules: CUBA_MODULES };
      renderHub();
      expect(screen.queryByText('Calendario')).toBeNull();
      expect(screen.getByText('Finanzas')).toBeTruthy();
    });

    it('shows the full list when modules is absent (old backend)', () => {
      mockUser = { name: 'Ana', country: 'CU' };
      renderHub();
      for (const group of MAS_GROUPS) expect(screen.getByText(group.title)).toBeTruthy();
      expect(screen.getByLabelText('Vencimientos')).toBeTruthy();
    });

    it('always shows Perfil even when modules is empty', () => {
      mockUser = { name: 'Ana', modules: [] };
      renderHub();
      expect(screen.getByLabelText('Perfil y ajustes')).toBeTruthy();
    });
  });
});
