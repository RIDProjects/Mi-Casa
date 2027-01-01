import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';
import MetasPage from '../pages/metas';
import { savingsGoalsAPI } from '../services/api';

let mockToday = '2026-01-31';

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
  savingsGoalsAPI: { getAll: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
}));

const goal = (over: any = {}) => ({
  id: 'g1', nombre: 'Viaje', emoji: '✈️', montoMeta: 1000, ahorrosActuales: 100,
  monthlyContribution: 100, mesesParaAhorrarla: 1, tasaInteres: 0, ...over,
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MetasPage /></QueryClientProvider>);
}

describe('MetasPage target month', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockToday = '2026-01-31';
  });

  it('clamps Jan 31 + 1 month to February instead of overflowing into March', async () => {
    (savingsGoalsAPI.getAll as jest.Mock).mockResolvedValue({ data: [goal({ mesesParaAhorrarla: 1 })] });

    renderPage();

    const estimate = await screen.findByText(/Estimado:/);
    expect(estimate).toHaveTextContent('feb 2026');
    expect(estimate).not.toHaveTextContent('mar');
  });

  it('keeps the day when the target month has it', async () => {
    mockToday = '2026-01-15';
    (savingsGoalsAPI.getAll as jest.Mock).mockResolvedValue({ data: [goal({ mesesParaAhorrarla: 3 })] });

    renderPage();

    const estimate = await screen.findByText(/Estimado:/);
    expect(estimate).toHaveTextContent('abr 2026');
  });
});
