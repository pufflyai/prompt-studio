import { Center, Spinner, Text } from "@chakra-ui/react";
import { EmptyState, WindowTitleBar } from "@pstdio/ui";
import type { DesktopLifecycleBridge } from "@/lib/desktop-lifecycle-bridge";
import type { DesktopWindowTab } from "@/lib/desktop-windows-bridge";
import { DesktopQuitConfirmation } from "@/modules/desktop/desktop-quit-confirmation";
import { DesktopUpgradeConfirmation, type DesktopUpgradeController } from "@/modules/updates/desktop-upgrade";
import { createDashboardParamFieldRenderer } from "@/shared/command-params/dashboard-param-field";
import { DashboardHostPreferences } from "@/shared/workbench/dashboard-host-preferences";
import type { WorkbenchCore } from "@/workbench/public/index";
import { useWorkbenchStore, Workbench, WorkbenchThemeProvider } from "@/workbench/public/react";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";

interface DesktopTabWindowProps {
  workbench?: WorkbenchCore;
  tab?: DesktopWindowTab;
  lifecycle?: DesktopLifecycleBridge;
  upgrade?: DesktopUpgradeController;
  platform: string;
  storage?: WorkbenchStorageLike;
}

export const DesktopTabWindow = (props: DesktopTabWindowProps) => {
  if (props.workbench && props.tab) return <OpenedTabWindow {...props} workbench={props.workbench} tab={props.tab} />;
  return (
    <WorkbenchThemeProvider>
      {props.lifecycle && <DesktopQuitConfirmation bridge={props.lifecycle} />}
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
          {props.lifecycle && <DesktopQuitConfirmation bridge={props.lifecycle} />}
          {props.upgrade && <DesktopUpgradeConfirmation upgrade={props.upgrade} workbench={workbench} />}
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
