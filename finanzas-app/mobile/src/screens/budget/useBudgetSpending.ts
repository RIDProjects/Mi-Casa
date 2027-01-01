import { useQuery } from '@tanstack/react-query';
import { summaryService } from '../../services/summary.service';
import { useScreenPolling } from '../../hooks/useScreenPolling';
import { useCurrentDate } from '../../hooks/useCurrentDate';

/** Real spend of the current month per budget category; null/undefined when unavailable. */
export const useBudgetSpending = () => {
  const pollInterval = useScreenPolling();
  // Reactive Havana month: the query key follows the calendar when it rolls over (S3, S5).
  const { month } = useCurrentDate();
  return useQuery({
    queryKey: ['budget-spending', month],
    refetchInterval: pollInterval,
    queryFn: () => summaryService.getBudgetSpending(month),
    staleTime: 0,
    retry: false,
  });
};
