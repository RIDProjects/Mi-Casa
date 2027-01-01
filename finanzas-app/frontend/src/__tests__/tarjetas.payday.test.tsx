import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';
import TarjetasPage from '../pages/tarjetas';
import { creditCardsAPI } from '../services/api';

let mockToday = '2026-11-10';

jest.mock('../lib/dates', () => {
  const actual = jest.requireActual('../lib/dates');
  return { ...actual, todayLocalISO: () => mockToday };
});
jest.mock('next/link', () => ({ __esModule: true, default: ({ children }: any) => <>{children}</> }));
jest.mock('../components/layout/Layout', () => ({
  __esModule: true,
  default: ({ children }: any) => <div>{children}</div>,
}));
jest.mock('react-hot-toast', () => {
  const t: any = jest.fn();
  t.success = jest.fn();
  t.error = jest.fn();
  return { __esModule: true, default: t };
});
jest.mock('../store/currency.store', () => ({
  useCurrencyStore: () => ({
    activeCurrencyCode: 'USD',
    rates: { USD: 1 },
    currencies: [{ currencyCode: 'USD', symbol: '$', isLocal: true }],
  }),
}));
jest.mock('../services/api', () => ({
  creditCardsAPI: { getAll: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
}));

const card = (over: any = {}) => ({
  id: 'c1', tipo: 'credit', banco: 'BPA', nombreTarjeta: 'Visa', tasaAnual: 24,
  saldoActual: 500, lineaCredito: 1000, fechaCorte: '5', fechaPago: '10', tipoPago: 'full',
  ...over,
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><TarjetasPage /></QueryClientProvider>);
}

describe('TarjetasPage payday countdown', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockToday = '2026-11-10';
  });

  it('shows "Pago hoy" on the payment day', async () => {
    (creditCardsAPI.getAll as jest.Mock).mockResolvedValue({ data: [card({ fechaPago: '10' })] });
    renderPage();
    expect(await screen.findByText('Pago hoy')).toBeInTheDocument();
  });

  it('counts the days to a later payment day this month', async () => {
    (creditCardsAPI.getAll as jest.Mock).mockResolvedValue({ data: [card({ fechaPago: '15' })] });
    renderPage();
    expect(await screen.findByText('Pago en 5d')).toBeInTheDocument();
  });

  it('rolls to next month when the payment day already passed', async () => {
    (creditCardsAPI.getAll as jest.Mock).mockResolvedValue({ data: [card({ fechaPago: '5' })] });
    renderPage();
    expect(await screen.findByText('Pago en 25d')).toBeInTheDocument();
  });
});
