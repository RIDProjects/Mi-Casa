import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react-native';
import MasScreen, { MAS_GROUPS } from '../MasScreen';
import { ThemeProvider } from '../../theme/ThemeContext';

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

const renderHub = () => render(<ThemeProvider><MasScreen /></ThemeProvider>);

describe('MasScreen', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    mockUser = { name: 'Ana Pérez' };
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
    ['Registrar compra', 'AddHouseholdExpense'],
    ['Lista de la compra', 'ShoppingList'],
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
      for (const kept of ['Movimientos', 'Metas', 'Fondo de emergencia', 'Patrimonio', 'Registrar compra', 'Lista de la compra', 'Gastos del hogar', 'Perfil y ajustes']) {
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
