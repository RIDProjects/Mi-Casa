import { useQuery } from '@tanstack/react-query';
import { summaryService } from '../../services/summary.service';
import { useScreenPolling } from '../../hooks/useScreenPolling';
import { currentMonthLocal } from '../../utils/dates';

/** Real spend of the current month per budget category; null/undefined when unavailable. */
export const useBudgetSpending = () => {
  const pollInterval = useScreenPolling();
  const month = currentMonthLocal();
  return useQuery({
    queryKey: ['budget-spending', month],
    refetchInterval: pollInterval,
    queryFn: () => summaryService.getBudgetSpending(month),
    staleTime: 0,
    retry: false,
  });
};
