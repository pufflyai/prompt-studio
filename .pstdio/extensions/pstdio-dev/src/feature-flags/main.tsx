import { viewDataEvents, workbenchCommands } from "@pstdio/sdk/extensions";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { TourChoice } from "../tour/model";
import { useBenchmarks } from "../webview/client";
import { createView } from "../webview/create-view";
import type { Flags } from "./definitions";
import { FeatureFlags } from "./feature-flags";

const key = ["feature-flags"];
const startTour = (index: number) => window.parent.postMessage({ kind: "psdev.tour.start", index }, "*");

// Only the preview page knows the tours. This sandboxed view asks for them and hears back when one finishes.
const useTours = () => {
  const [tours, setTours] = useState<TourChoice[]>();
  useEffect(() => {
    if (!document.documentElement.hasAttribute("data-psdev-tour")) return;
    const receive = (event: MessageEvent) => {
      if (event.source === window.parent && event.data?.kind === "psdev.tour.list") setTours(event.data.tours);
    };
    window.addEventListener("message", receive);
    window.parent.postMessage({ kind: "psdev.tour.list" }, "*");
    return () => window.removeEventListener("message", receive);
  }, []);
  return tours;
};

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
  const queries = useQueryClient();
  const tours = useTours();
  const execute = async (commandId: string, params: Partial<Flags> | { includePending: true }) => {
    const response = await host.call("commands.execute", { commandId, params });
    if (!response.outcome.ok) throw new Error(response.outcome.reason);
    return response.outcome.value as Flags;
  };
  const flags = useQuery({
    queryKey: key,
    networkMode: "always",
    queryFn: () => execute(workbenchCommands.readFeatureFlags.id, { includePending: true }),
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
    teams_enabled: useFlag("teams_enabled", save),
    managed_extensions_enabled: useFlag("managed_extensions_enabled", save),
    sessions_widget_enabled: useFlag("sessions_widget_enabled", save),
  };
  return (
    <FeatureFlags
      t={t}
      tours={tours}
      onStartTour={startTour}
      flags={flags.data}
      controls={controls}
      error={flags.error?.message}
      onRetry={() => void flags.refetch()}
    />
  );
};

export default createView(Widget, "popover");
