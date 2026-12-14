import type { UpdateSettingsInput } from "@pstdio/sdk/api";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { getInstallationSettings } from "@/shared/settings/synced-settings";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "@/workbench/public/react";

export const useSettings = () => {
  const settings = getInstallationSettings();
  const data = useSyncExternalStore(settings.subscribe, settings.read, settings.read);
  const query = useQuery({
    queryKey: ["settings"],
    queryFn: async ({ signal }) => {
      await settings.bootstrap(signal);
      return null;
    },
  });
  return { ...query, data, isLoading: !data && query.isLoading };
};

export const useUpdateSettings = () => {
  const settings = getInstallationSettings();
  return useMutation({
    mutationFn: (input: UpdateSettingsInput) =>
      settings.submit(input, { id: WORKBENCH_SETTINGS_OPEN_COMMAND_ID, args: { panelId: "runtime" } }).result,
  });
};
