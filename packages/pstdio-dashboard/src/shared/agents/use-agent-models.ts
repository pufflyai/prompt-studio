import { collectPages, PstdioApiError } from "@pstdio/sdk/client";
import { useQuery } from "@tanstack/react-query";
import { getApiClient } from "@/lib/api";

export const useAgentModels = (agentId: string, options?: { enabled?: boolean; projectId?: string }) =>
  useQuery({
    queryKey: ["agent-models", agentId, options?.projectId ?? "all"],
    queryFn: () => collectPages((page) => getApiClient().agents.queryModels(options?.projectId, agentId, page)),
    enabled: options?.enabled ?? true,
    // A 404 means the harness does not resolve (extension disabled/uninstalled) — retrying cannot help.
    retry: (failureCount, error) => !(error instanceof PstdioApiError && error.status === 404) && failureCount < 3,
  });
