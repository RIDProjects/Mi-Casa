import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';
import DashboardPage from '../pages/dashboard';
import { budgetAPI, debtsAPI, insightsAPI, investmentsAPI, summaryAPI, transactionsAPI } from '../services/api';

jest.mock('next/router', () => ({ useRouter: () => ({ pathname: '/dashboard', replace: jest.fn() }) }));
jest.mock('next/link', () => ({ __esModule: true, default: ({ children }: any) => <>{children}</> }));
jest.mock('../components/layout/Layout', () => ({ __esModule: true, default: ({ children }: any) => <div>{children}</div> }));
jest.mock('../components/ui/OnboardingBanner', () => ({ OnboardingBanner: () => null }));
jest.mock('../components/ui/HealthScore', () => ({ HealthScore: () => null }));
jest.mock('../components/ui/DebtHealthCard', () => ({ DebtHealthCard: () => null }));
jest.mock('../store/auth.store', () => ({
  useAuthStore: () => ({
    hasPermission: () => true,
    isAdminGlobal: () => false,
    isAuthenticated: true,
    user: { name: 'Ana Pérez' },
  }),
}));
jest.mock('../store/currency.store', () => ({
  useCurrencyStore: () => ({
    activeCurrencyCode: 'CUP',
    rates: { CUP: 1, USD: 100, EUR: null },
    currencies: [{ currencyCode: 'CUP', symbol: '$', isLocal: true }],
  }),
}));
jest.mock('../hooks/useVisibleMonth', () => ({
  useVisibleMonth: () => ({ year: 2026, month: 11, setYear: jest.fn(), setMonth: jest.fn() }),
}));
jest.mock('recharts', () => {
  const ReactLib = require('react');
  const Pass = ({ children }: any) => ReactLib.createElement('div', null, children);
  const Pie = ({ data }: any) => ReactLib.createElement('div', { 'data-testid': 'pie-data' }, JSON.stringify(data));
  return { PieChart: Pass, Pie, Cell: Pass, Tooltip: Pass, ResponsiveContainer: Pass, Legend: Pass };
});
jest.mock('../services/api', () => ({
  budgetAPI: { getAll: jest.fn() },
  debtsAPI: { getSummary: jest.fn(), getAll: jest.fn() },
  transactionsAPI: { getSummary: jest.fn(), getByMonth: jest.fn() },
  summaryAPI: { getGlobal: jest.fn() },
  insightsAPI: { get: jest.fn() },
  investmentsAPI: { getAll: jest.fn() },
}));

const budget = () => ({
  id: 'b1',
  savingsTargetPercent: 0,
  localCurrency: 'CUP',
  rates: { CUP: 1, USD: 100, EUR: null },
  categories: [
    {
      id: 'c1',
      name: 'Casa',
      expenses: [
        { amount: 10, periodicity: 'monthly', currencyCode: 'USD' },
        { amount: 100, periodicity: 'monthly', currencyCode: null },
      ],
    },
    {
      id: 'c2',
      name: 'Viaje',
      expenses: [{ amount: 50, periodicity: 'monthly', currencyCode: 'EUR' }],
    },
  ],
  summary: {
    totalMonthlyIncome: 1000, totalMonthlyExpenses: 200, available: 800,
    savingsTargetAmount: 0, antExpensesTotal: 0, advisory: 'ok', missingRates: ['EUR'],
  },
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><DashboardPage /></QueryClientProvider>);
}

describe('DashboardPage gastos por categoría en moneda local (S8)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (budgetAPI.getAll as jest.Mock).mockResolvedValue({ data: [budget()] });
    (debtsAPI.getSummary as jest.Mock).mockResolvedValue({ data: { totalTheyOweMe: 0, totalIOwe: 0, balance: 0 } });
    (debtsAPI.getAll as jest.Mock).mockResolvedValue({ data: [] });
    (transactionsAPI.getSummary as jest.Mock).mockResolvedValue({ data: { totalIncome: 1000, totalExpenses: 0, expectedExpenses: 0 } });
    (insightsAPI.get as jest.Mock).mockResolvedValue({ data: {} });
    (investmentsAPI.getAll as jest.Mock).mockResolvedValue({ data: [] });
    (summaryAPI.getGlobal as jest.Mock).mockResolvedValue({ data: { netWorth: { total: 0 }, savingsGoals: { count: 0 } } });
  });

  it('converts each category per currency, excludes missing-rate lines and flags them', async () => {
    renderPage();

    const pie = await screen.findByTestId('pie-data');
    const data = JSON.parse(pie.textContent || '[]');
    // 10 USD × 100 + 100 CUP = 1100; the EUR category has no rate and is left out
    expect(data).toEqual([{ name: 'Casa', value: 1100 }]);
    expect(screen.getByText(/Sin tasa de cambio para EUR/)).toBeInTheDocument();
  });
});
