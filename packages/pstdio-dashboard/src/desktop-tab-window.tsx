import { Center, Spinner, Text } from "@chakra-ui/react";
import { EmptyState, WindowTitleBar } from "@pstdio/ui";
import type { DesktopWindowTab } from "@/lib/desktop-windows-bridge";
import { createDashboardParamFieldRenderer } from "@/shared/command-params/dashboard-param-field";
import { DashboardHostPreferences } from "@/workbench/integration/dashboard-host-preferences";
import type { WorkbenchCore } from "./workbench/model";
import type { WorkbenchStorageLike } from "./workbench/persistence/local-storage-persistence";
import { useWorkbenchStore } from "./workbench/shell/shared/use-workbench-store";
import { WorkbenchThemeProvider } from "./workbench/shell/theme/workbench-theme-provider";
import { Workbench } from "./workbench/shell/workbench/workbench";

interface DesktopTabWindowProps {
  workbench?: WorkbenchCore;
  tab?: DesktopWindowTab;
  platform: string;
  storage?: WorkbenchStorageLike;
}

export const DesktopTabWindow = (props: DesktopTabWindowProps) => {
  if (props.workbench && props.tab) return <OpenedTabWindow {...props} workbench={props.workbench} tab={props.tab} />;
  return (
    <WorkbenchThemeProvider>
      <WindowTitleBar platform={props.platform} />
      <Center flex="1">
        <EmptyState title="Could not open tab" description="The project is unavailable." />
      </Center>
    </WorkbenchThemeProvider>
  );
};

const OpenedTabWindow = (props: DesktopTabWindowProps & { workbench: WorkbenchCore; tab: DesktopWindowTab }) => {
  const { workbench, tab, platform, storage } = props;
  const { widgetId, error } = useWorkbenchStore(tab.store, (state) => state);
  const { region, placement } = tab.target;
  const title = placement.title ?? placement.resource?.label;
  return (
    <Workbench
      workbench={workbench}
      themeStorage={storage}
      renderParamField={createDashboardParamFieldRenderer(workbench)}
      titleBar={
        <>
          <DashboardHostPreferences workbench={workbench} />
          <WindowTitleBar platform={platform}>{title ? <Text truncate>{title}</Text> : null}</WindowTitleBar>
        </>
      }
      singleTab={{
        region,
        widgetId,
        fallback: (
          <Center flex="1">
            {error || widgetId ? (
              <EmptyState title="Could not open tab" description={error ?? "The tab is no longer available."} />
            ) : (
              <Spinner aria-label="Opening tab" />
            )}
          </Center>
        ),
      }}
    />
  );
};
