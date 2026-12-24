import { getDashboard, refreshDashboard } from "@/lib/finpulse/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export function useDashboard() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => getDashboard(),
    staleTime: 30000,
    refetchInterval: 15 * 60 * 1000,
  });
  const refresh = useMutation({
    mutationFn: (category: string) => refreshDashboard({ data: category }),
    onSuccess: (data) => {
      qc.setQueryData(["dashboard"], data);
      // Manual imports run in the worker. Refresh the visible data after the next polling cycle.
      for (const ms of [20000, 60000])
        window.setTimeout(() => void qc.invalidateQueries({ queryKey: ["dashboard"] }), ms);
    },
  });
  return { ...query, refresh };
}
