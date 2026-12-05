import { ErrorBoundary } from "@pstdio/ui";
import { useEffect, useSyncExternalStore } from "react";
import type { DesktopLifecycleBridge } from "@/lib/desktop-lifecycle-bridge";
import { reportWorkbenchError } from "@/lib/workbench-error-report";
import { DesktopQuitConfirmation } from "@/modules/desktop/desktop-quit-confirmation";
import { DesktopStartupAppearance } from "@/modules/desktop/desktop-startup-appearance";
import { DesktopProjectRecovery } from "@/modules/projects/components/desktop-project-recovery";
import { DesktopProjectTabs } from "@/modules/projects/components/desktop-project-tabs";
import type { DesktopProjectTabsController } from "@/modules/projects/desktop-project-tabs-controller";
import { DesktopUpgradeConfirmation, type DesktopUpgradeController } from "@/modules/updates/desktop-upgrade";
import { getDashboardExtensionsReadyProjectId } from "@/shared/extensions/extension-readiness";
import { DashboardWorkbenchView } from "@/workbench/integration/dashboard-workbench-view";
import type { WorkbenchCore } from "./workbench/model";
import type { WorkbenchTabTarget } from "./workbench/model/controllers/composition/open-workbench-tab";
import type { WorkbenchStorageLike } from "./workbench/persistence/local-storage-persistence";
import { WorkbenchTabWindowContext } from "./workbench/shell/region/tab-window-context";
import { useWorkbenchStore } from "./workbench/shell/shared/use-workbench-store";

interface DesktopProjectWorkbenchesProps {
  controller: DesktopProjectTabsController;
  lifecycle: DesktopLifecycleBridge | undefined;
  upgrade: DesktopUpgradeController | undefined;
  platform: string;
  storage: WorkbenchStorageLike | undefined;
  additionalWindow: boolean;
  onOpenProjectWindow?: (projectId: string) => Promise<void>;
  confirmProjectWindow?: ProjectWindowConfirmation;
  onOpenTabWindow?: (target: WorkbenchTabTarget) => Promise<void>;
}

interface ProjectWindowConfirmation {
  projectId: string;
  confirm: () => Promise<void>;
}

const ConfirmProjectWindow = ({
  workbench,
  confirmation,
}: {
  workbench: WorkbenchCore;
  confirmation: ProjectWindowConfirmation;
}) => {
  const ready = useWorkbenchStore(
    workbench.context.store,
    () => getDashboardExtensionsReadyProjectId(workbench) === confirmation.projectId,
  );
  useEffect(() => {
    if (ready) void confirmation.confirm().catch((error) => reportWorkbenchError(error, confirmation.projectId));
  }, [ready, confirmation]);
  return null;
};

/** Keeps each loaded project tab mounted; the workbench hides the inactive ones. */
export const DesktopProjectWorkbenches = (props: DesktopProjectWorkbenchesProps) => {
  const {
    controller,
    lifecycle,
    platform,
    storage,
    upgrade,
    additionalWindow,
    onOpenProjectWindow,
    onOpenTabWindow,
    confirmProjectWindow,
  } = props;
  const { active, workbenches } = useSyncExternalStore(
    controller.subscribeState,
    controller.getState,
    controller.getState,
  );
  useEffect(() => controller.disposeReleased());

  return workbenches.map((entry) => {
    const visible = entry === active;
    const quitConfirmation = visible && !additionalWindow && lifecycle && (
      <DesktopQuitConfirmation bridge={lifecycle} />
    );
    const recovery = (
      <DesktopProjectRecovery {...{ controller, entry, platform, storage, visible }}>
        {quitConfirmation}
      </DesktopProjectRecovery>
    );
    return (
      <ErrorBoundary
        key={entry.key}
        fallback={recovery}
        onError={(error, info) => {
          controller.fail(entry);
          reportWorkbenchError(error, entry.projectId, info.componentStack);
        }}
      >
        {entry.workbench ? (
          <WorkbenchTabWindowContext.Provider value={entry.projectId ? onOpenTabWindow : undefined}>
            <DashboardWorkbenchView
              panelControlsPlacement="host"
              workbench={entry.workbench}
              storage={storage}
              titleBar={
                <>
                  <DesktopProjectTabs
                    workbench={entry.workbench}
                    controller={controller}
                    platform={platform}
                    onOpenWindow={onOpenProjectWindow}
                  />
                  {visible && confirmProjectWindow && entry.projectId === confirmProjectWindow.projectId && (
                    <ConfirmProjectWindow workbench={entry.workbench} confirmation={confirmProjectWindow} />
                  )}
                  {/* Window-wide parts follow the visible project: one startup theme, one quit dialog. */}
                  {visible && lifecycle && <DesktopStartupAppearance bridge={lifecycle} />}
                  {quitConfirmation}
                  {visible && upgrade && <DesktopUpgradeConfirmation workbench={entry.workbench} upgrade={upgrade} />}
                </>
              }
            />
          </WorkbenchTabWindowContext.Provider>
        ) : (
          recovery
        )}
      </ErrorBoundary>
    );
  });
};
