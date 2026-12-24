import "./react-scan-bootstrap";
import "@pstdio/ui/style.css";

import { PstdioApiError } from "@pstdio/sdk/client";
import { ErrorBoundary, HostStorageProvider } from "@pstdio/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { restoreDashboardLocalePreference } from "@/i18n/config";
import { getApiClient } from "@/lib/api";
import { storeBrowserSession, takeBrowserLoginCode, waitForBrowserLoginLink } from "@/lib/browser-session";
import { observeClientErrors, reportClientError } from "@/lib/client-errors";
import { connectDesktopCommands } from "@/lib/desktop-commands";
import { resolveDesktopLifecycleBridge } from "@/lib/desktop-lifecycle-bridge";
import { createDesktopProjectTabs } from "@/lib/desktop-project-tabs-bridge";
import { connectDesktopUpdateNotices } from "@/lib/desktop-update-notices";
import { connectDesktopWindows, type DesktopWindowTab, restoreDesktopWindowTab } from "@/lib/desktop-windows-bridge";
import {
  captureProjectWindowState,
  createDesktopWorkbenchStorage,
  scopeDesktopWorkbenchStorage,
} from "@/lib/desktop-workbench-storage";
import { connectDashboardSync } from "@/lib/sync/dashboard-sync";
import { SyncProvider } from "@/lib/sync/sync-provider";
import { reportWorkbenchError } from "@/lib/workbench-error-report";
import { DesktopQuitConfirmation } from "@/modules/desktop/desktop-quit-confirmation";
import { DesktopStartupAppearance } from "@/modules/desktop/desktop-startup-appearance";
import { createPerformanceMonitoring } from "@/modules/performance/module";
import { BrowserAppHeader } from "@/modules/projects/components/browser-app-header";
import { connectDesktopNotifications } from "@/modules/projects/desktop-notifications";
import type { DesktopProjectTabsController } from "@/modules/projects/desktop-project-tabs-controller";
import { connectDesktopResourceLinks } from "@/modules/projects/desktop-resource-links";
import { createProjectSetupHandoff } from "@/modules/projects/setup/project-setup-handoff";
import { createDesktopUpgrade, DesktopUpgradeConfirmation } from "@/modules/updates/desktop-upgrade";
import { keepDashboardChatDraftsIn } from "@/shared/app/chat-draft-storage";
import { dashboardWorkbenchStorageNamespace } from "@/shared/app/dashboard-workbench-storage-keys";
import { createDashboardPageLocationBrowser, readPageUrlProjectId } from "@/shared/app/page-location-browser";
import { createDashboardProjectSelectionPersistence } from "@/shared/app/project-selection-persistence";
import { BrowserSignInRequired } from "@/shared/components/browser-sign-in-required";
import { DashboardWorkbenchView } from "@/shared/workbench/dashboard-workbench-view";
import { WebviewErrorContext } from "@/workbench/public/extensions";
import { keepSubmittedLabelsIn } from "@/workbench/public/index";
import { WorkbenchThemeProvider } from "@/workbench/public/react";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";
import { DesktopProjectWorkbenches } from "./desktop-project-workbenches";
import { DesktopTabWindow } from "./desktop-tab-window";
import { createDashboardWorkbench } from "./workbench";
import "./i18n";
import { createPreviewFetch } from "./preview-fetch";

if (document.querySelector('meta[name="pstdio-preview-assets"]')) {
  window.fetch = createPreviewFetch(window.fetch.bind(window)) as typeof window.fetch;
}

// `pst` and the desktop app open a login link with a single-use code in the fragment (ADR 0057).
// The code leaves the address bar first, so a reload or a copied URL never carries it.
const signInFromLoginLink = async ({ code, hash }: ReturnType<typeof takeBrowserLoginCode>) => {
  if (!code) return;
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}${hash}`);
  try {
    const { secret } = await getApiClient().runtime.claimBrowserSession(code);
    storeBrowserSession(secret);
  } catch {
    // A used or expired code leaves the browser signed out, and the sign-in page explains what to do.
  }
};

// A runtime accepts a browser only with the session that `pst` or the desktop app gives it.
// A server without auth has no runtime routes and answers 404.
const isBrowserSignedOut = async () => {
  try {
    await getApiClient().runtime.ready();
    return false;
  } catch (error) {
    return error instanceof PstdioApiError && error.status === 401;
  }
};

const showDashboardFailure = (error: unknown, componentStack?: string | null) => {
  reportWorkbenchError(error, undefined, componentStack);
};

const renderDashboard = async () => {
  observeClientErrors();
  const root = createRoot(document.getElementById("root")!, {
    onUncaughtError: (error, info) => showDashboardFailure(error, info.componentStack),
  });
  const initialLink = takeBrowserLoginCode(window.location.hash);
  const url = new URL(window.location.href);
  const preparingDesktop = Boolean(window.promptStudioDesktop) && url.searchParams.has("desktop-startup");
  if (preparingDesktop) {
    url.searchParams.delete("desktop-startup");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }
  const login = preparingDesktop && !initialLink.code ? await waitForBrowserLoginLink() : initialLink;
  // After the initial native link arrives, later links restart an already loading or mounted dashboard.
  window.addEventListener("hashchange", () => {
    if (takeBrowserLoginCode(window.location.hash).code) window.location.reload();
  });
  await signInFromLoginLink(login);
  if (await isBrowserSignedOut()) {
    root.render(
      <StrictMode>
        <WorkbenchThemeProvider>
          <BrowserSignInRequired />
        </WorkbenchThemeProvider>
      </StrictMode>,
    );
    return;
  }

  const sync = connectDashboardSync();
  try {
    await mountWorkbench(root, sync);
  } catch (error) {
    await sync.dispose();
    throw error;
  }
};

const mountWorkbench = async (root: ReturnType<typeof createRoot>, sync: ReturnType<typeof connectDashboardSync>) => {
  const [windows, projectTabs, sharedStorage] = await Promise.all([
    connectDesktopWindows(window.promptStudioDesktop),
    createDesktopProjectTabs(window.promptStudioDesktop),
    createDesktopWorkbenchStorage(window.promptStudioDesktop),
  ]);
  const launch = windows?.launch;
  const storage =
    launch && sharedStorage
      ? scopeDesktopWorkbenchStorage(sharedStorage, window.sessionStorage, launch.projectState)
      : sharedStorage;
  if (sharedStorage) await restoreDashboardLocalePreference(sharedStorage);
  keepDashboardChatDraftsIn(storage);
  keepSubmittedLabelsIn(sharedStorage);
  const desktopLifecycle = resolveDesktopLifecycleBridge(window.promptStudioDesktop);
  const desktopWorkbenches = projectTabs
    ? startDesktopProjectWorkbenches(projectTabs.controller, storage, launch)
    : undefined;
  const workbenches = desktopWorkbenches ?? startBrowserWorkbench(storage);
  const stopDesktopCommands = launch?.tab
    ? undefined
    : connectDesktopCommands(window.promptStudioDesktop, workbenches.getActive);
  if (projectTabs && !launch?.tab) {
    const stop = connectDesktopResourceLinks(window.promptStudioDesktop, projectTabs.controller);
    if (stop) window.addEventListener("pagehide", stop, { once: true });
  }
  const desktopUpgrade = createDesktopUpgrade(window.promptStudioDesktop);
  const stopDesktopUpdateNotices = connectDesktopUpdateNotices(
    launch ? undefined : window.promptStudioDesktop,
    workbenches.getActive,
    projectTabs?.controller.subscribeState,
    desktopUpgrade?.update,
  );
  if (projectTabs && window.promptStudioDesktop?.notifications) {
    const stop = connectDesktopNotifications(projectTabs.controller, window.promptStudioDesktop.notifications);
    window.addEventListener("pagehide", stop, { once: true });
  }
  if (stopDesktopCommands) window.addEventListener("pagehide", stopDesktopCommands, { once: true });
  if (stopDesktopUpdateNotices) window.addEventListener("pagehide", stopDesktopUpdateNotices, { once: true });
  // E2E specs and the packaged launch benchmark drive the visible workbench.
  Object.defineProperty(window, "__pstdioDashboardWorkbench", { configurable: true, get: workbenches.getActive });

  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    root.unmount();
    workbenches.dispose();
    void sync.dispose();
  });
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
        <WorkbenchThemeProvider>
          <ErrorBoundary onError={(error, info) => showDashboardFailure(error, info.componentStack)}>
            <WebviewErrorContext.Provider value={reportClientError}>
              <SyncProvider sync={sync}>{renderWindow()}</SyncProvider>
            </WebviewErrorContext.Provider>
          </ErrorBoundary>
        </WorkbenchThemeProvider>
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

void renderDashboard().catch(showDashboardFailure);
