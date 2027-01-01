import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';
import PurchasesPage from '../pages/purchases';
import { purchasesAPI } from '../services/api';

jest.mock('next/link', () => ({ __esModule: true, default: ({ children }: any) => <>{children}</> }));
jest.mock('../components/layout/Layout', () => ({
  __esModule: true,
  default: ({ children }: any) => <div>{children}</div>,
}));
jest.mock('../store/auth.store', () => ({
  useAuthStore: () => ({ hasPermission: () => true }),
}));
jest.mock('../store/currency.store', () => ({
  useCurrencyStore: () => ({
    currencies: [
      { id: '1', currencyCode: 'CUP', currencyName: 'Peso', symbol: '$', locale: 'es-ES', isLocal: true, isActive: true },
      { id: '2', currencyCode: 'USD', currencyName: 'Dólar', symbol: 'US$', locale: 'en-US', isLocal: false, isActive: true },
      { id: '3', currencyCode: 'EUR', currencyName: 'Euro', symbol: '€', locale: 'es-ES', isLocal: false, isActive: true },
    ],
    rates: { CUP: 1, USD: 500, EUR: null },
    activeCurrencyCode: 'CUP',
  }),
}));
jest.mock('../hooks/useVisibleMonth', () => ({
  useVisibleMonth: () => ({ year: 2026, month: 1, setYear: jest.fn(), setMonth: jest.fn() }),
}));
jest.mock('../services/api', () => ({
  purchasesAPI: { getLists: jest.fn(), createList: jest.fn(), updateList: jest.fn() },
}));

const list = (items: any[], over: any = {}) => ({
  id: 'l1', name: '2026-01', description: null, budget: 0, localCurrencyCode: null,
  budgetSynced: false, items,
  summary: { total: 0, budget: 0, remaining: null, status: 'ok', purchased: 0, pending: 0, count: items.length },
  ...over,
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><PurchasesPage /></QueryClientProvider>);
}

describe('PurchasesPage stored local-amount snapshots (S7/S8)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses the stored amountLocal of each item instead of converting with today\'s rate', async () => {
    (purchasesAPI.getLists as jest.Mock).mockResolvedValue({
      data: [list([{
        id: 'i1', name: 'Arroz', quantity: 2, unitPrice: 10, currency: 'USD',
        amountLocal: 7600, exchangeRate: 380, lugar: 'Mercado',
      }])],
    });
    renderPage();

    expect(await screen.findByText('Arroz')).toBeInTheDocument();
    // stored snapshot: 2 × 10 × 380 = 7600; today's rate (500) would give 10000
    expect(screen.getAllByText(/7[.,\s\u00a0]?600/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/10[.,\s\u00a0]?000/)).not.toBeInTheDocument();
  });

  it('keeps the read-time fallback for items with a NULL snapshot and a configured rate', async () => {
    (purchasesAPI.getLists as jest.Mock).mockResolvedValue({
      data: [list([{
        id: 'i1', name: 'Pan', quantity: 1, unitPrice: 10, currency: 'USD',
        amountLocal: null, exchangeRate: null, lugar: 'Mercado',
      }])],
    });
    renderPage();

    expect(await screen.findByText('Pan')).toBeInTheDocument();
    // 1 × 10 × 500 (today's rate fallback)
    expect(screen.getAllByText(/5[.,\s\u00a0]?000/).length).toBeGreaterThan(0);
  });

  it('excludes items without a rate, flags the missing currency and never treats the rate as 1', async () => {
    (purchasesAPI.getLists as jest.Mock).mockResolvedValue({
      data: [list([
        { id: 'i1', name: 'Vino', quantity: 1, unitPrice: 10, currency: 'EUR', amountLocal: null, lugar: 'Mercado' },
        { id: 'i2', name: 'Arroz', quantity: 1, unitPrice: 100, currency: 'CUP', amountLocal: 100, lugar: 'Mercado' },
      ])],
    });
    renderPage();

    expect(await screen.findByText(/Sin tasa de cambio para EUR/)).toBeInTheDocument();
    // total is only the 100 CUP item, not 110 (raw EUR) or 100 + 10×1
    expect(screen.getAllByText(/\$100/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/\$110/)).not.toBeInTheDocument();
  });
});
