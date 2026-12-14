import "@pstdio/ui/style.css";
import {
  createWebviewClient,
  defineExtensionView,
  viewDataEvents,
  type WebviewHostProps,
  workbenchCommands,
} from "@pstdio/sdk/extensions";
import { useScopedQuery, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { Activity, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "./button";
import { CloudContext } from "./cloud-context";
import { CloudDetails } from "./cloud-details";
import { CloudLabel } from "./cloud-label";
import { CloudSettings } from "./cloud-settings";
import type { cloudCommands } from "./project-state";
import { TeamSettings } from "./team-settings";
import { useCloud } from "./use-cloud";

const Status = (props: { projectId?: string }) => {
  const { projectId } = props;
  const { data, online, error } = useCloud(projectId, "status");
  return (
    <Button variant="ghost-static" size="xs" tabIndex={-1} h="100dvh" data-testid="cloud-status-item">
      <CloudLabel data={data} online={online} error={error} />
    </Button>
  );
};

export const cloudView = (screen: "status" | "details" | "settings" | "team") =>
  defineExtensionView<WebviewHostProps>({
    render(context) {
      const client = createWebviewClient<typeof cloudCommands>(context.host);
      const App = () => {
        const { projectId } = useSyncExternalStore(context.propsStore.subscribe, context.propsStore.get);
        const visible = useWebviewVisibility();
        const flags = useScopedQuery(
          client.queries.query({
            id: "cloud.feature-flags",
            events: [viewDataEvents.featureFlagsChanged],
            async read() {
              const { outcome } = await context.host.call("commands.execute", {
                commandId: workbenchCommands.readFeatureFlags.id,
                params: {},
              });
              if (!outcome.ok) throw new Error(outcome.reason);
              return outcome.value as NonNullable<typeof workbenchCommands.readFeatureFlags.result>;
            },
          }),
          visible && (screen === "settings" || screen === "team"),
        ).data;
        let content = <Status key={projectId} projectId={projectId} />;
        if (screen === "details") content = <CloudDetails key={projectId} projectId={projectId} />;
        if (screen === "settings")
          content = (
            <CloudSettings teamsEnabled={flags?.teams_enabled === true} key={projectId} projectId={projectId} />
          );
        if (screen === "team")
          content = (
            <TeamSettings
              managedExtensionsEnabled={flags?.teams_enabled === true && flags.managed_extensions_enabled === true}
              key={projectId}
              projectId={projectId}
            />
          );
        return (
          <ChakraProvider value={psTheme}>
            <CloudContext value={{ client, t: context.t }}>
              {screen === "details" ? content : <Activity mode={visible ? "visible" : "hidden"}>{content}</Activity>}
            </CloudContext>
          </ChakraProvider>
        );
      };
      const root = createRoot(context.mount);
      root.render(<App />);
      return () => {
        root.unmount();
        client.queries.dispose();
      };
    },
  });
