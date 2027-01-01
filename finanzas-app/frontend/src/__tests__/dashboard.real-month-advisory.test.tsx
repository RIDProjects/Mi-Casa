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
    activeCurrencyCode: 'USD',
    rates: { USD: 1 },
    currencies: [{ currencyCode: 'USD', symbol: '$', isLocal: true }],
  }),
}));
jest.mock('../hooks/useVisibleMonth', () => ({ useVisibleMonth: () => ({ year: 2026, month: 11, setYear: jest.fn(), setMonth: jest.fn() }) }));
jest.mock('recharts', () => {
  const ReactLib = require('react');
  const Pass = ({ children }: any) => ReactLib.createElement('div', null, children);
  return { PieChart: Pass, Pie: Pass, Cell: Pass, Tooltip: Pass, ResponsiveContainer: Pass, Legend: Pass };
});
jest.mock('../services/api', () => ({
  budgetAPI: { getAll: jest.fn() },
  debtsAPI: { getSummary: jest.fn(), getAll: jest.fn() },
  transactionsAPI: { getSummary: jest.fn(), getByMonth: jest.fn() },
  summaryAPI: { getGlobal: jest.fn() },
  insightsAPI: { get: jest.fn() },
  investmentsAPI: { getAll: jest.fn() },
}));

const budget = (over: any = {}) => ({
  id: 'b1', savingsTargetPercent: 0, categories: [],
  summary: {
    totalMonthlyIncome: 1000, totalMonthlyExpenses: 200, available: 800,
    savingsTargetAmount: 0, antExpensesTotal: 0, advisory: 'ok',
  },
  ...over,
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><DashboardPage /></QueryClientProvider>);
}

describe('DashboardPage advisory source (S10)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (budgetAPI.getAll as jest.Mock).mockResolvedValue({ data: [budget()] });
    (debtsAPI.getSummary as jest.Mock).mockResolvedValue({ data: { totalTheyOweMe: 0, totalIOwe: 0, balance: 0 } });
    (debtsAPI.getAll as jest.Mock).mockResolvedValue({ data: [] });
    (transactionsAPI.getSummary as jest.Mock).mockResolvedValue({ data: { totalIncome: 1000, totalExpenses: 0, expectedExpenses: 0 } });
    (insightsAPI.get as jest.Mock).mockResolvedValue({ data: {} });
    (investmentsAPI.getAll as jest.Mock).mockResolvedValue({ data: [] });
    (summaryAPI.getGlobal as jest.Mock).mockResolvedValue({
      data: { netWorth: { total: 0 }, savingsGoals: { count: 0 }, month: { income: 1000, spent: 1250, remaining: -250 } },
    });
  });

  it('uses real month data for the advisory even when the planned advisory is ok', async () => {
    renderPage();
    expect(await screen.findByText('Gastos superan ingresos')).toBeInTheDocument();
    expect(screen.getByText('Tus gastos reales de este mes superan tus ingresos.')).toBeInTheDocument();
  });

  it('uses real month data when it is healthy even if the plan is in danger', async () => {
    (budgetAPI.getAll as jest.Mock).mockResolvedValue({
      data: [budget({ summary: { totalMonthlyIncome: 1000, totalMonthlyExpenses: 1200, available: -200, savingsTargetAmount: 0, antExpensesTotal: 0, advisory: 'danger' } })],
    });
    (summaryAPI.getGlobal as jest.Mock).mockResolvedValue({
      data: { netWorth: { total: 0 }, savingsGoals: { count: 0 }, month: { income: 1000, spent: 100, remaining: 900 } },
    });
    renderPage();
    expect(await screen.findByText('En camino con tus metas')).toBeInTheDocument();
    expect(screen.getByText('Tus gastos reales de este mes están dentro de tus ingresos.')).toBeInTheDocument();
  });

  it('rewords the advisory to refer to the plan when there is no real month block', async () => {
    (summaryAPI.getGlobal as jest.Mock).mockResolvedValue({
      data: { netWorth: { total: 0 }, savingsGoals: { count: 0 } },
    });
    renderPage();
    expect(await screen.findByText('En camino con tus metas')).toBeInTheDocument();
    expect(screen.getByText(/Según tu presupuesto/)).toBeInTheDocument();
  });
});
