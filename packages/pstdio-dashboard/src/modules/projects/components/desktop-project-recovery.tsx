import { EmptyState, WindowTabs, WindowTitleBar } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Folder } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import type { WorkbenchStorageLike } from "../../../workbench/persistence/local-storage-persistence";
import { WorkbenchThemeProvider } from "../../../workbench/shell/theme/workbench-theme-provider";
import { findDashboardProjectRow } from "../data/project-data";
import type { DesktopProjectTabsController, DesktopProjectWorkbench } from "../desktop-project-tabs-controller";

interface DesktopProjectRecoveryProps {
  controller: DesktopProjectTabsController;
  entry: DesktopProjectWorkbench;
  children?: ReactNode;
  platform: string;
  storage?: WorkbenchStorageLike;
  visible: boolean;
}

export const ProjectRecoveryMessage = (props: { canSwitch: boolean; retry: () => void }) => {
  const { canSwitch, retry } = props;
  const retryButton = useRef<HTMLButtonElement>(null);
  useEffect(() => retryButton.current?.focus(), []);
  return (
    <main className="dashboard-row" style={{ justifyContent: "center", flex: "1", padding: "var(--pstdio-space-xl)" }}>
      <EmptyState
        role="alert"
        title="This project couldn’t open"
        description={canSwitch ? "Try opening it again or switch to another project." : undefined}
      >
        <SdkButton ref={retryButton} onClick={retry}>
          Retry project
        </SdkButton>
      </EmptyState>
    </main>
  );
};

export const DesktopProjectRecovery = (props: DesktopProjectRecoveryProps) => {
  const { children, controller, entry, platform, storage, visible } = props;
  if (!visible) return null;
  // Recovery reads just the tab's plain text label. It can also render while its project row is unavailable.
  const tabs = controller.getProjectIds().map((id) => {
    const name = findDashboardProjectRow(id)?.name;
    return {
      id,
      label: typeof name === "string" && name ? name : "Project",
      icon: <Folder aria-hidden="true" />,
      closable: id === entry.projectId,
    };
  });
  return (
    <WorkbenchThemeProvider themeStorage={storage}>
      <div
        className="dashboard-stack"
        style={{
          height: "100dvh",
          minWidth: 0,
          backgroundColor: "var(--ui-background)",
          color: "var(--ui-foreground)",
        }}
      >
        <WindowTitleBar platform={platform}>
          <WindowTabs
            aria-label="Project tabs"
            tabs={tabs}
            selectedId={entry.projectId}
            onSelect={(id) => controller.select(id)}
            onClose={(id) => controller.close(id)}
          />
        </WindowTitleBar>
        <ProjectRecoveryMessage canSwitch={tabs.length > 1} retry={() => controller.retry(entry)} />
        {children}
      </div>
    </WorkbenchThemeProvider>
  );
};
