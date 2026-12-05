import {
  getDashboardExtensionsReadyProjectId,
  subscribeDashboardExtensionsReadyProject,
} from "@/shared/extensions/extension-readiness";
import { createWorkbenchStore, type WorkbenchCore } from "../workbench/model";
import {
  openWorkbenchTab,
  type WorkbenchTabTarget,
} from "../workbench/model/controllers/composition/open-workbench-tab";

interface DesktopWindowLaunch {
  projectId: string;
  tab?: string;
  projectState?: Record<string, string>;
}

interface DesktopWindowsBridge {
  openWindow: (launch: DesktopWindowLaunch) => Promise<void>;
  takeWindowLaunch: () => Promise<DesktopWindowLaunch | null>;
  confirmProjectWindow?: () => Promise<void>;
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
    openProject: (projectId: string, projectState: Record<string, string>) =>
      value.openWindow({ projectId, projectState }),
    confirmProjectWindow: value.confirmProjectWindow,
    openTab: (target: WorkbenchTabTarget) => {
      if (!target.projectId) throw new Error("Open a project before opening a tab in a new window");
      return value.openWindow({ projectId: target.projectId, tab: JSON.stringify(target) });
    },
  };
};

export const restoreDesktopWindowTab = (workbench: WorkbenchCore, serialized: string, projectId: string) => {
  const target = JSON.parse(serialized) as WorkbenchTabTarget;
  const store = createWorkbenchStore<{ widgetId?: string; error?: string }>({
    name: "desktop.window-tab",
    initialState: {},
  });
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
          void openWorkbenchTab(workbench, target).then(
            (widgetId) => store.setState(widgetId ? { widgetId } : { error: "This tab could not be opened." }),
            (error) =>
              store.setState({ error: error instanceof Error ? error.message : "This tab could not be opened." }),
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
  return { store, target };
};

export type DesktopWindowTab = ReturnType<typeof restoreDesktopWindowTab>;
