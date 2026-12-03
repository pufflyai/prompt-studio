import { openWorkbenchTab, runUserAction, type WorkbenchCore, type WorkbenchTabTarget } from "@pstdio/workbench";
import {
  getDashboardExtensionsReadyProjectId,
  subscribeDashboardExtensionsReadyProject,
} from "@/shared/extensions/extension-readiness";

interface DesktopWindowLaunch {
  projectId: string;
  tab?: string;
}

interface DesktopWindowsBridge {
  openWindow: (launch: DesktopWindowLaunch) => Promise<void>;
  takeWindowLaunch: () => Promise<DesktopWindowLaunch | null>;
}

const isDesktopWindowsBridge = (value: unknown): value is DesktopWindowsBridge =>
  Boolean(
    value &&
      typeof value === "object" &&
      "openWindow" in value &&
      typeof value.openWindow === "function" &&
      "takeWindowLaunch" in value &&
      typeof value.takeWindowLaunch === "function",
  );

export const connectDesktopWindows = async (value: unknown) => {
  if (!isDesktopWindowsBridge(value)) return undefined;
  const launch = await value.takeWindowLaunch();
  return {
    launch,
    openProject: (projectId: string) => value.openWindow({ projectId }),
    openTab: (target: WorkbenchTabTarget) => {
      if (!target.projectId) throw new Error("Open a project before opening a tab in a new window");
      return value.openWindow({ projectId: target.projectId, tab: JSON.stringify(target) });
    },
  };
};

export const restoreDesktopWindowTab = (workbench: WorkbenchCore, serialized: string, projectId: string) => {
  workbench.registerModule({
    id: "dashboard.desktop-window-tab",
    activate() {
      let disposed = false;
      const restore = () => {
        if (getDashboardExtensionsReadyProjectId(workbench) !== projectId) return;
        unsubscribe();
        // Project bootstrap applies the initial page in the same notification.
        queueMicrotask(() => {
          if (disposed) return;
          void runUserAction(workbench, "Open tab in new window", () =>
            openWorkbenchTab(workbench, JSON.parse(serialized) as WorkbenchTabTarget),
          );
        });
      };
      const unsubscribe = subscribeDashboardExtensionsReadyProject(workbench, restore);
      restore();
      return {
        dispose() {
          disposed = true;
          unsubscribe();
        },
      };
    },
  });
};
