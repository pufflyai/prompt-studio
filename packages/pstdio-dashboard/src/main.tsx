import "./react-scan-bootstrap";
import "@pstdio/ui/style.css";

import { PstdioApiError } from "@pstdio/sdk/client";
import { HostStorageProvider } from "@pstdio/ui";
import { StrictMode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { apiClientOptions, getApiClient } from "@/lib/api";
import {
  clearBrowserSession,
  readBrowserSession,
  storeBrowserSession,
  type takeBrowserLoginCode,
} from "@/lib/browser-session";
import { createDashboardDisposal } from "@/lib/dashboard-disposal";
import { connectDashboardLogin } from "@/lib/dashboard-login";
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
import { retainRuntimeConnection } from "@/lib/runtime-connection";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { SyncProvider } from "@/lib/sync/sync-provider";
import { reportWorkbenchError } from "@/lib/workbench-error-report";
import { DesktopQuitConfirmation } from "@/modules/desktop/desktop-quit-confirmation";
import { DesktopStartupAppearance } from "@/modules/desktop/desktop-startup-appearance";
import { createPerformanceMonitoring } from "@/modules/performance/module";
import { BrowserAppHeader } from "@/modules/projects/components/browser-app-header";
import type { DesktopProjectTabsController } from "@/modules/projects/desktop-project-tabs-controller";
import { createProjectSetupHandoff } from "@/modules/projects/setup/project-setup-handoff";
import { createDesktopUpgrade, DesktopUpgradeConfirmation } from "@/modules/updates/desktop-upgrade";
import { keepDashboardChatDraftsIn } from "@/shared/app/chat-draft-storage";
import { dashboardWorkbenchStorageNamespace } from "@/shared/app/dashboard-workbench-storage-keys";
import { createDashboardPageLocationBrowser, readPageUrlProjectId } from "@/shared/app/page-location-browser";
import { createDashboardProjectSelectionPersistence } from "@/shared/app/project-selection-persistence";
import { BrowserSignInRequired } from "@/shared/components/browser-sign-in-required";
import { recoverDashboardLogin } from "@/shared/components/dashboard-login-recovery";
import { getRuntimePaintCache } from "@/shared/extensions/first-paint/runtime-paint-cache";
import { DashboardWorkbenchView } from "@/shared/workbench/dashboard-workbench-view";
import { WorkbenchThemeProvider } from "@/workbench/public/react";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";
import { DesktopProjectWorkbenches } from "./desktop-project-workbenches";
import { DesktopTabWindow } from "./desktop-tab-window";
import { createDashboardWorkbench } from "./workbench";
import "./i18n";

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
const isBrowserSignedOut = async (connection = apiClientOptions()) => {
  try {
    await getApiClient(connection).runtime.ready();
    return false;
  } catch (error) {
    return error instanceof PstdioApiError && error.status === 401;
  }
};

const showDashboardFailure = (error: unknown, componentStack?: string | null) => {
  reportWorkbenchError(error, undefined, componentStack);
};

const renderDashboard = async () => {
  const root = createRoot(document.getElementById("root")!, {
    onUncaughtError: (error, info) => showDashboardFailure(error, info.componentStack),
  });
  const url = new URL(window.location.href);
  const preparingDesktop = Boolean(window.promptStudioDesktop) && url.searchParams.has("desktop-startup");
  if (preparingDesktop) {
    url.searchParams.delete("desktop-startup");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }
  // Native launch state is consumed once, even when the initial login replaces a cached connection.
  const native = connectNativeDashboard();
  await connectDashboardLogin({
    target: window,
    preparingDesktop,
    hasSession: Boolean(readBrowserSession()),
    claim: signInFromLoginLink,
    mount: (awaitingLogin) => mountDashboard(root, native, awaitingLogin),
    recover: (_error, retry) => recoverDashboardLogin(root, retry),
    reload: () => window.location.reload(),
  });
};

const connectNativeDashboard = async () => {
  const [windows, sharedStorage] = await Promise.all([
    connectDesktopWindows(window.promptStudioDesktop),
    createDesktopWorkbenchStorage(window.promptStudioDesktop),
  ]);
  const launch = windows?.launch;
  const storage =
    launch && sharedStorage
      ? scopeDesktopWorkbenchStorage(sharedStorage, window.sessionStorage, launch.projectState)
      : sharedStorage;
  return { windows, storage };
};

const mountDashboard = async (
  root: Root,
  native: ReturnType<typeof connectNativeDashboard>,
  awaitingLogin: boolean,
) => {
  const connection = apiClientOptions();
  const releaseConnection = retainRuntimeConnection(connection);
  try {
    return await mountDashboardConnection(root, native, awaitingLogin, connection, releaseConnection);
  } catch (error) {
    releaseConnection();
    throw error;
  }
};

const mountDashboardConnection = async (
  root: Root,
  native: ReturnType<typeof connectNativeDashboard>,
  awaitingLogin: boolean,
  connection: ReturnType<typeof apiClientOptions>,
  releaseConnection: () => void,
) => {
  const hasSession = Boolean(connection.token);
  if (!hasSession && (await isBrowserSignedOut(connection))) {
    releaseConnection();
    root.render(
      <StrictMode>
        <WorkbenchThemeProvider>
          <BrowserSignInRequired />
        </WorkbenchThemeProvider>
      </StrictMode>,
    );
    return async () => {};
  }

  let lifetime: ReturnType<typeof createDashboardDisposal> | undefined;
  if (hasSession && !awaitingLogin)
    void isBrowserSignedOut(connection).then((signedOut) => {
      if (signedOut && !lifetime?.isRetiring()) {
        clearBrowserSession(connection.token, connection.baseUrl);
        window.location.reload();
      }
    });
  const owner = getRuntimeCollections(connection);
  await getRuntimePaintCache(owner).ready;
  const [{ windows, storage }, projectTabs] = await Promise.all([
    native,
    createDesktopProjectTabs(window.promptStudioDesktop),
  ]);
  const launch = windows?.launch;
  keepDashboardChatDraftsIn(storage);
  const desktopLifecycle = resolveDesktopLifecycleBridge(window.promptStudioDesktop);
  const desktopWorkbenches = projectTabs
    ? startDesktopProjectWorkbenches(projectTabs.controller, storage, launch)
    : undefined;
  const workbenches = desktopWorkbenches ?? startBrowserWorkbench(storage);
  const stopDesktopCommands = launch?.tab
    ? undefined
    : connectDesktopCommands(window.promptStudioDesktop, workbenches.getActive);
  const desktopUpgrade = createDesktopUpgrade(window.promptStudioDesktop);
  const stopDesktopUpdateNotices = connectDesktopUpdateNotices(
    launch ? undefined : window.promptStudioDesktop,
    workbenches.getActive,
    projectTabs?.controller.subscribeState,
    desktopUpgrade?.update,
  );
  // E2E specs and the packaged launch benchmark drive the visible workbench.
  Object.defineProperty(window, "__pstdioDashboardWorkbench", { configurable: true, get: workbenches.getActive });

  lifetime = createDashboardDisposal({
    connection,
    detach: () => {
      window.removeEventListener("pagehide", pageHide);
      stopDesktopCommands?.();
      stopDesktopUpdateNotices?.();
      flushSync(() => root.render(null));
    },
    disposeWorkbench: async () => {
      await workbenches.dispose();
      releaseConnection();
    },
  });
  const pageHide = (event: PageTransitionEvent) => {
    if (!event.persisted) void lifetime?.dispose();
  };
  window.addEventListener("pagehide", pageHide);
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
        <SyncProvider>{renderWindow()}</SyncProvider>
      </HostStorageProvider>
    </StrictMode>,
  );
  return lifetime.dispose;
};

const startBrowserWorkbench = (storage: WorkbenchStorageLike | undefined) => {
  // Send native layout writes before a following Quit request can close the renderer.
  const workbench = createDashboardWorkbench({ storage, layoutDebounceMs: storage ? 0 : undefined });
  return { getActive: () => workbench, dispose: () => workbench.dispose() };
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
    dispose: async () => {
      connection.dispose();
      try {
        await controller.dispose();
      } finally {
        performance.dispose();
      }
    },
  };
};

void renderDashboard().catch(showDashboardFailure);
