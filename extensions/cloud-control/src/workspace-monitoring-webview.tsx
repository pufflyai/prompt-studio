import "@pstdio/ui/style.css";
import { Box, ChakraProvider } from "@chakra-ui/react";
import { accountEvents, createWebviewClient, defineExtensionView, type PageParams } from "@pstdio/sdk/extensions";
import { useWebviewScope } from "@pstdio/sdk/extensions/react";
import { psTheme } from "@pstdio/ui";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { deployedMachineId, selectedWorkspaceSignIn } from "./lab-navigation";
import type { Section } from "./relay/model";
import { deployedMachineKind } from "./resources";
import type { MonitoringCommands } from "./workspace-monitoring-client";
import { WorkspaceMonitoringDashboard } from "./workspace-monitoring-dashboard";
import { WorkspaceMonitoringDetail } from "./workspace-monitoring-detail";
import { monitoringRange } from "./workspace-monitoring-range";
import { MonitoringError } from "./workspace-monitoring-ui";

export default defineExtensionView({
  render(context) {
    const { host, mount, propsStore, t, page } = context;
    const client = createWebviewClient<MonitoringCommands>(host);
    const root = createRoot(mount);

    function Monitoring() {
      const scope = useWebviewScope(client.queries);
      const props = useSyncExternalStore(propsStore.subscribe, propsStore.get);
      const { resource, pageParams: params } = props;
      const machine = resource?.type === deployedMachineKind.id ? resource : undefined;
      const signIn = selectedWorkspaceSignIn(machine);
      const [revision, setRevision] = useState(0);
      const [relaySection, setRelaySection] = useState<Section>("Overview");
      useEffect(() => client.events.subscribe(accountEvents.changed, () => setRevision((value) => value + 1)), []);
      const range = monitoringRange(params?.["monitoring-range"]);
      const locale = context.locale;
      const [error, setError] = useState<string>();
      const showError = (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure));
      const update = (params: PageParams) => {
        setError(undefined);
        void page.updateParams(params).catch(showError);
      };
      return (
        <Box h="100dvh" display="flex" flexDirection="column" minW="0" bg="bg" color="fg">
          {error && <MonitoringError message={error} t={t} dismiss={() => setError(undefined)} />}
          <Box flex="1" minH="0">
            {machine ? (
              <WorkspaceMonitoringDetail
                key={`${machine.id}:${range}:${signIn}:${revision}:${scope}`}
                client={client}
                machineId={deployedMachineId(machine.id)!}
                expectedCloudSignIn={signIn}
                range={range}
                changeRange={(value) => update({ "monitoring-range": value })}
                locale={locale}
                t={t}
              />
            ) : (
              <WorkspaceMonitoringDashboard
                key={`${range}:${revision}:${scope}`}
                client={client}
                range={range}
                locale={locale}
                t={t}
                update={update}
                relaySection={{ value: relaySection, onChange: setRelaySection }}
              />
            )}
          </Box>
        </Box>
      );
    }

    root.render(
      <ChakraProvider value={psTheme}>
        <Monitoring />
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
