import "./react-scan-bootstrap";
import "@pstdio/ui/style.css";

import { HostStorageProvider } from "@pstdio/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { restoreInitialDashboardLocale } from "@/i18n/config";
import { observeClientErrors, reportClientError } from "@/lib/client-errors";
import { connectDesktopCommands } from "@/lib/desktop-commands";
import { resolveDesktopLifecycleBridge } from "@/lib/desktop-lifecycle-bridge";
import { connectDesktopUpdateNotices } from "@/lib/desktop-update-notices";
import { connectDesktopWindows, type DesktopWindowTab, restoreDesktopWindowTab } from "@/lib/desktop-windows-bridge";
import { captureProjectWindowState, scopeDesktopWorkbenchStorage } from "@/lib/desktop-workbench-storage";
import type { DashboardSession } from "@/lib/startup-session";
import { SyncProvider } from "@/lib/sync/sync-provider";
import { reportWorkbenchError } from "@/lib/workbench-error-report";
import { DesktopQuitConfirmation } from "@/modules/desktop/desktop-quit-confirmation";
import { DesktopStartupAppearance } from "@/modules/desktop/desktop-startup-appearance";
import { createPerformanceMonitoring } from "@/modules/performance/module";
import { BrowserAppHeader } from "@/modules/projects/components/browser-app-header";
import { connectDesktopNotifications } from "@/modules/projects/desktop-notifications";
import { DesktopProjectTabsController } from "@/modules/projects/desktop-project-tabs-controller";
import { connectDesktopResourceLinks } from "@/modules/projects/desktop-resource-links";
import { createProjectSetupHandoff } from "@/modules/projects/setup/project-setup-handoff";
import { createDesktopUpgrade, DesktopUpgradeConfirmation } from "@/modules/updates/desktop-upgrade";
import { keepDashboardChatDraftsIn } from "@/shared/app/chat-draft-storage";
import { dashboardWorkbenchStorageNamespace } from "@/shared/app/dashboard-workbench-storage-keys";
import { createDashboardPageLocationBrowser, readPageUrlProjectId } from "@/shared/app/page-location-browser";
import { createDashboardProjectSelectionPersistence } from "@/shared/app/project-selection-persistence";
import { BrowserSignInRequired } from "@/shared/components/browser-sign-in-required";
import { DashboardErrorBoundary } from "@/shared/components/dashboard-error-boundary";
import { DashboardWorkbenchView } from "@/shared/workbench/dashboard-workbench-view";
import { WebviewErrorContext } from "@/workbench/public/extensions";
import { keepSubmittedLabelsIn } from "@/workbench/public/index";
import { WorkbenchThemeProvider } from "@/workbench/public/react";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";
import { DesktopProjectWorkbenches } from "./desktop-project-workbenches";
import { DesktopTabWindow } from "./desktop-tab-window";
import { createDashboardWorkbench } from "./workbench";
import "./i18n";
const showDashboardFailure = (error: unknown, componentStack?: string | null) => {
  reportWorkbenchError(error, undefined, componentStack);
};

export const renderDashboard = async (session: DashboardSession | undefined, signal: AbortSignal) => {
  observeClientErrors();
  const root = createRoot(document.getElementById("root")!, {
    onUncaughtError: (error, info) => showDashboardFailure(error, info.componentStack),
  });
  signal.addEventListener("abort", () => root.unmount(), { once: true });
  if (!session) {
    await restoreInitialDashboardLocale(undefined, signal);
    signal.throwIfAborted();
    root.render(
      <StrictMode>
        <WorkbenchThemeProvider>
          <BrowserSignInRequired />
        </WorkbenchThemeProvider>
      </StrictMode>,
    );
    return;
  }

  await mountWorkbench(root, session, signal);
};

const mountWorkbench = async (root: ReturnType<typeof createRoot>, session: DashboardSession, signal: AbortSignal) => {
  const { sync, sharedStorage, projectTabs: tabs } = session;
  // Taking a window launch consumes its project state. Wait for the UI module before doing so.
  const [windows] = await Promise.all([
    connectDesktopWindows(window.promptStudioDesktop),
    restoreInitialDashboardLocale(sharedStorage, signal),
  ]);
  signal.throwIfAborted();
  const launch = windows?.launch;
  const storage =
    launch && sharedStorage
      ? scopeDesktopWorkbenchStorage(sharedStorage, window.sessionStorage, launch.projectState)
      : sharedStorage;
  const projectTabs = tabs
    ? {
        platform: tabs.platform,
        controller: new DesktopProjectTabsController(tabs.projectIds, tabs.persist),
      }
    : undefined;
  keepDashboardChatDraftsIn(storage);
  keepSubmittedLabelsIn(sharedStorage);
  const desktopLifecycle = resolveDesktopLifecycleBridge(window.promptStudioDesktop);
  const desktopWorkbenches = projectTabs
    ? startDesktopProjectWorkbenches(projectTabs.controller, storage, launch)
    : undefined;
  const workbenches = desktopWorkbenches ?? startBrowserWorkbench(storage);
  signal.addEventListener("abort", () => workbenches.dispose(), { once: true });
  const stopDesktopCommands = launch?.tab
    ? undefined
    : connectDesktopCommands(window.promptStudioDesktop, workbenches.getActive);
  if (stopDesktopCommands) signal.addEventListener("abort", stopDesktopCommands, { once: true });
  if (projectTabs && !launch?.tab) {
    const stop = connectDesktopResourceLinks(window.promptStudioDesktop, projectTabs.controller);
    if (stop) signal.addEventListener("abort", stop, { once: true });
  }
  const desktopUpgrade = createDesktopUpgrade(window.promptStudioDesktop);
  const stopDesktopUpdateNotices = connectDesktopUpdateNotices(
    launch ? undefined : window.promptStudioDesktop,
    workbenches.getActive,
    projectTabs?.controller.subscribeState,
    desktopUpgrade?.update,
  );
  if (stopDesktopUpdateNotices) signal.addEventListener("abort", stopDesktopUpdateNotices, { once: true });
  if (projectTabs && window.promptStudioDesktop?.notifications) {
    const stop = connectDesktopNotifications(projectTabs.controller, window.promptStudioDesktop.notifications);
    signal.addEventListener("abort", stop, { once: true });
  }
  // E2E specs and the packaged launch benchmark drive the visible workbench.
  Object.defineProperty(window, "__pstdioDashboardWorkbench", { configurable: true, get: workbenches.getActive });

  signal.addEventListener(
    "abort",
    () => {
      Reflect.deleteProperty(window, "__pstdioDashboardWorkbench");
    },
    { once: true },
  );
  const renderWindow = () => {
    if (projectTabs && launch?.tab)
      return (
        <DesktopTabWindow
          workbench={desktopWorkbenches?.getActive()}
          tab={desktopWorkbenches?.tab}
          platform={projectTabs.platform}
          storage={storage}
        />
      );
    if (projectTabs)
      return (
        <DesktopProjectWorkbenches
          controller={projectTabs.controller}
          lifecycle={desktopLifecycle}
          upgrade={desktopUpgrade}
          platform={projectTabs.platform}
          storage={storage}
          onOpenProjectWindow={
            windows
              ? (projectId) => windows.openProject(projectId, captureProjectWindowState(storage, projectId))
              : undefined
          }
          confirmProjectWindow={
            launch?.projectState && windows?.confirmProjectWindow
              ? { projectId: launch.projectId, confirm: windows.confirmProjectWindow }
              : undefined
          }
          onOpenTabWindow={windows?.openTab}
          additionalWindow={Boolean(launch)}
        />
      );
    return (
      <DashboardWorkbenchView
        prioritizeResource={new URLSearchParams(location.search).has("resource")}
        panelControlsPlacement="host"
        workbench={workbenches.getActive()!}
        storage={storage}
        titleBar={
          <>
            <BrowserAppHeader workbench={workbenches.getActive()!} />
            {desktopUpgrade && (
              <DesktopUpgradeConfirmation workbench={workbenches.getActive()!} upgrade={desktopUpgrade} />
            )}
            {desktopLifecycle && (
              <>
                <DesktopStartupAppearance bridge={desktopLifecycle} />
                <DesktopQuitConfirmation bridge={desktopLifecycle} />
              </>
            )}
          </>
        }
      />
    );
  };
  root.render(
    <StrictMode>
      <HostStorageProvider storage={storage}>
        <DashboardErrorBoundary
          storage={storage}
          onError={(error, info) => showDashboardFailure(error, info.componentStack)}
        >
          <WebviewErrorContext.Provider value={reportClientError}>
            <SyncProvider sync={sync}>{renderWindow()}</SyncProvider>
          </WebviewErrorContext.Provider>
        </DashboardErrorBoundary>
      </HostStorageProvider>
    </StrictMode>,
  );
};

const startBrowserWorkbench = (storage: WorkbenchStorageLike | undefined) => {
  // Send native layout writes before a following Quit request can close the renderer.
  const workbench = createDashboardWorkbench({ storage, layoutDebounceMs: storage ? 0 : undefined });
  return { getActive: () => workbench, dispose: () => void workbench.dispose() };
};

// Each visited desktop tab keeps its own workbench. They share the window's navigation,
// saved project selection, and performance monitoring.
const startDesktopProjectWorkbenches = (
  controller: DesktopProjectTabsController,
  storage: WorkbenchStorageLike | undefined,
  launch?: { projectId: string; tab?: string } | null,
) => {
  const pageLocationBrowser = createDashboardPageLocationBrowser(window);
  const persistence = createDashboardProjectSelectionPersistence({
    namespace: dashboardWorkbenchStorageNamespace,
    storage,
  });
  const performance = createPerformanceMonitoring();
  const setupHandoff = createProjectSetupHandoff();
  const launchProject = launch && controller.getProjectIds().includes(launch.projectId) ? launch.projectId : undefined;
  let tab: DesktopWindowTab | undefined;
  controller.start({
    persistence,
    projectId: launch?.tab
      ? launchProject
      : (readPageUrlProjectId(pageLocationBrowser.current().url) ??
        persistence.getSelectedProjectId() ??
        launchProject),
    onWorkbenchError: (projectId, error) => reportWorkbenchError(error, projectId),
    createWorkbench: (projectId, active, projectTabs) => {
      const workbench = createDashboardWorkbench({
        active,
        projectId,
        projectTabs,
        setupHandoff,
        pageLocationBrowser,
        performance,
        storage,
        // Send native layout writes before a following Quit request can close the renderer.
        layoutDebounceMs: 0,
      });
      if (projectId && projectId === launchProject && launch?.tab && !tab) {
        tab = restoreDesktopWindowTab(workbench, launch.tab, projectId);
      }
      return workbench;
    },
  });
  const connection = controller.connect();
  return {
    tab,
    getActive: controller.getActiveWorkbench,
    dispose: () => {
      connection.dispose();
      controller.dispose();
      performance.dispose();
    },
  };
};
