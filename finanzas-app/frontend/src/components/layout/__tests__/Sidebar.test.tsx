import React from 'react';
import { render, screen } from '@testing-library/react';
import Sidebar from '../Sidebar';
import { useAuthStore } from '../../../store/auth.store';
import { useRouter } from 'next/router';

jest.mock('next/router', () => ({ useRouter: jest.fn() }));
jest.mock('react-query', () => ({ useQuery: () => ({ data: [] }) }));
jest.mock('../../../services/api', () => ({ notificationsAPI: { getAll: jest.fn() } }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { error: jest.fn() } }));

window.HTMLElement.prototype.scrollIntoView = jest.fn();

const CUBA = ['dashboard', 'presupuesto', 'transacciones', 'ahorros', 'fondo-emergencia', 'patrimonio', 'deudas', 'compras', 'registro-gastos', 'notificaciones'];

function setup(modules?: string[]) {
  (useRouter as unknown as jest.Mock).mockReturnValue({ pathname: '/dashboard' });
  useAuthStore.setState({
    user: { id: '1', name: 'U', email: 'u@x.com', roles: [{ name: 'admin' }], modules } as any,
    token: 't',
    isAuthenticated: true,
  });
  render(<Sidebar />);
}

describe('Sidebar edition filter', () => {
  it('hides Cuba-hidden items when modules lacks them', () => {
    setup(CUBA);
    for (const label of ['Tarjetas', 'Cuotas', 'Créditos', 'Inversiones', 'Reportes', 'Simulador', 'Liquidar Deudas', 'Vencimientos']) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
    for (const label of ['Dashboard', 'Presupuesto', 'Deudas', 'Patrimonio', 'Notificaciones']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it('shows every item when modules is absent', () => {
    setup(undefined);
    for (const label of ['Tarjetas', 'Cuotas', 'Vencimientos', 'Reportes', 'Inversiones']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });
});
