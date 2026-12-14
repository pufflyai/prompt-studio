import { viewDataEvents, workbenchCommands } from "@pstdio/sdk/extensions";
import { useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useBenchmarks } from "../webview/client";
import { createView } from "../webview/create-view";
import { FeatureFlags, type Flags } from "./feature-flags";

const key = ["feature-flags"];

const useFlag = (name: keyof Flags, save: (patch: Partial<Flags>) => Promise<Flags>) => {
  const queries = useQueryClient();
  const update = useMutation({
    networkMode: "always",
    mutationFn: (checked: boolean) => save({ [name]: checked }),
    onSettled: () => queries.invalidateQueries({ queryKey: key }),
  });
  return {
    pending: update.isPending ? update.variables : undefined,
    onChange: update.mutate,
    failure: update.error && {
      message: update.error.message,
      dismiss: update.reset,
      retry: () => update.mutate(update.variables),
    },
  };
};

const Widget = () => {
  const { client, host, t } = useBenchmarks();
  const visible = useWebviewVisibility();
  const queries = useQueryClient();
  const execute = async (commandId: string, params: Partial<Flags> | { includePending: true }) => {
    const response = await host.call("commands.execute", { commandId, params });
    if (!response.outcome.ok) throw new Error(response.outcome.reason);
    return response.outcome.value as Flags;
  };
  const flags = useQuery({
    queryKey: key,
    networkMode: "always",
    queryFn: () => execute(workbenchCommands.readFeatureFlags.id, { includePending: true }),
    enabled: visible,
    retry: false,
  });
  useEffect(
    () =>
      client.events.subscribe(viewDataEvents.featureFlagsChanged, () => {
        void queries.invalidateQueries({ queryKey: key });
      }),
    [client, queries],
  );
  const save = (patch: Partial<Flags>) => execute(workbenchCommands.updateFeatureFlags.id, patch);
  const controls = {
    notifications_enabled: useFlag("notifications_enabled", save),
    machine_tokens_enabled: useFlag("machine_tokens_enabled", save),
    teams_enabled: useFlag("teams_enabled", save),
    managed_extensions_enabled: useFlag("managed_extensions_enabled", save),
  };
  return (
    <FeatureFlags
      t={t}
      flags={flags.data}
      controls={controls}
      error={flags.error?.message}
      onRetry={() => void flags.refetch()}
    />
  );
};

export default createView(Widget, "popover");
