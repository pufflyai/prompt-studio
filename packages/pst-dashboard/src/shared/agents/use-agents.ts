import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentInfo } from "pstdio-api-contracts";
import { getApiClient } from "@/lib/api";
import { loadAgents } from "./load-agents";

/** How long availability probes may get no answer before the harness counts as unavailable. */
export const UNCONFIRMED_AVAILABILITY_GRACE_MS = 60_000;

export type LoadedAgent = AgentInfo & {
  /** When probes for this harness started getting no answer. Cleared by the next conclusive probe. */
  unconfirmedSince?: number;
};

/**
 * A probe that got no answer (a slow or restarting backend) keeps the last conclusive availability.
 * Once probes stay inconclusive past the grace period, the harness is treated as unavailable.
 */
export const settleAgentAvailability = (
  previous: LoadedAgent[] | undefined,
  next: AgentInfo[],
  now: number,
): LoadedAgent[] =>
  next.map((agent) => {
    if (!agent.availability.inconclusive) return agent;
    const before = previous?.find(({ id }) => id === agent.id);
    const unconfirmedSince = before?.unconfirmedSince ?? now;
    if (now - unconfirmedSince >= UNCONFIRMED_AVAILABILITY_GRACE_MS)
      return { ...agent, unconfirmedSince, availability: { ...agent.availability, inconclusive: false } };
    const kept = before && !before.availability.inconclusive ? before.availability : agent.availability;
    return { ...agent, unconfirmedSince, availability: kept };
  });

export const useAgents = (projectId?: string) => {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["agents-info", projectId ?? "all"],
    queryFn: async ({ signal, queryKey }) =>
      settleAgentAvailability(
        queryClient.getQueryData<LoadedAgent[]>(queryKey),
        await loadAgents(getApiClient().agents, projectId, signal),
        Date.now(),
      ),
    // Extension availability can change in another window.
    refetchInterval: 15_000,
  });
};
