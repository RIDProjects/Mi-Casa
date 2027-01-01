import React from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useBudgetSpending } from '../useBudgetSpending';
import { summaryService } from '../../../services/summary.service';

const mockCurrent = { todayISO: '2026-10-31', month: '2026-10', year: 2026, monthNumber: 10, day: 31 };

jest.mock('../../../hooks/useCurrentDate', () => ({ useCurrentDate: () => mockCurrent }));
jest.mock('../../../services/summary.service', () => ({
  summaryService: { getBudgetSpending: jest.fn() },
}));

const getBudgetSpending = summaryService.getBudgetSpending as jest.Mock;

let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

describe('useBudgetSpending (S3, S5)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mockCurrent.month = '2026-10';
    getBudgetSpending.mockResolvedValue(null);
  });

  it('asks for the real spend of the current Havana month', async () => {
    renderHook(() => useBudgetSpending(), { wrapper });
    await waitFor(() => expect(getBudgetSpending).toHaveBeenCalledWith('2026-10'));
  });

  it('follows the calendar month when it rolls over while the screen stays open', async () => {
    const { rerender } = renderHook(() => useBudgetSpending(), { wrapper });
    await waitFor(() => expect(getBudgetSpending).toHaveBeenCalledWith('2026-10'));

    mockCurrent.month = '2026-11';
    rerender(undefined as never);
    await waitFor(() => expect(getBudgetSpending).toHaveBeenCalledWith('2026-11'));
  });
});
