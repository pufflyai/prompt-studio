import type { HarnessParamValues } from "@pstdio/ui/param-editor";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getApiClient } from "@/lib/api";

const queryKey = (projectId: string | undefined, agentId: string | undefined, model?: string) => [
  "harness-param-defaults",
  projectId ?? "",
  agentId ?? "",
  model ?? "",
];

export const useHarnessParamDefaults = (projectId: string | undefined, agentId: string | undefined, model?: string) =>
  useQuery({
    queryKey: queryKey(projectId, agentId, model),
    enabled: Boolean(projectId && agentId),
    queryFn: () => getApiClient().agents.getParamDefaults(projectId!, agentId!, model),
  });

export const useUpdateHarnessParamDefaults = (projectId: string | undefined, agentId: string | undefined) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: HarnessParamValues) => getApiClient().agents.setParamDefaults(projectId!, agentId!, params),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey(projectId, agentId), data);
      void queryClient.invalidateQueries({ queryKey: ["harness-param-defaults", projectId ?? "", agentId ?? ""] });
    },
  });
};

export const useApplyHarnessPreset = (projectId: string, select: (id: string, model?: string) => Promise<unknown>) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      harnessId,
      model,
      params,
    }: {
      harnessId: string;
      model?: string;
      params?: HarnessParamValues;
    }) => {
      if (!params || !Object.keys(params).length) return select(harnessId, model);
      const api = getApiClient().agents;
      const { defaults } = await api.getParamDefaults(projectId, harnessId);
      await api.setParamDefaults(projectId, harnessId, { ...defaults, ...params });
      try {
        await select(harnessId, model);
      } catch (error) {
        await api.setParamDefaults(projectId, harnessId, defaults);
        throw error;
      } finally {
        await queryClient.invalidateQueries({ queryKey: ["harness-param-defaults", projectId, harnessId] });
      }
    },
  });
};
