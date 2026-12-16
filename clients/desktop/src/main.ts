import { join } from "node:path";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, protocol, shell } from "electron";
import { createLogger, resolveDefaultLogPath } from "pstdio-logging";
import { resolvePstdioRuntimeDescriptorPath } from "pstdio-paths";
import { createMacOSCliSetup } from "./cli/macos-cli-setup";
import { runWindowsInstallerEvent, windowsInstallerEvent } from "./cli/windows-installer";
import { formatDesktopDiagnostics } from "./diagnostics/diagnostics";
import { exportDiagnostics, exportFromMenu } from "./diagnostics/export";
import { observeDesktopFailures } from "./diagnostics/failures";
import { workbenchErrorDetails } from "./diagnostics/workbench-error";
import { registerDesktopIpc } from "./ipc/register-desktop-ipc";
import { createDeviceFileSaver } from "./ipc/save-device-file";
import {
  type DesktopRecoveryError,
  type DesktopState,
  initialDesktopState,
  transitionDesktopState,
} from "./lifecycle/lifecycle-machine";
import { askToCancelActiveWork, showNativeRecovery } from "./lifecycle/native-recovery";
import { createQuitFlow } from "./lifecycle/quit-flow";
import { recoveryError } from "./lifecycle/recovery-error";
import { createRecoveryPresentation } from "./lifecycle/recovery-presentation";
import { createRuntimeRecovery } from "./lifecycle/runtime-recovery";
import { startWorkbench } from "./lifecycle/start-workbench";
import { createDesktopPerformanceMonitor } from "./performance/create-desktop-performance-monitor";
import { createApplicationMenuTemplate, setApplicationCommandsEnabled } from "./release/application-menu";
import { createDesktopUpdates } from "./release/desktop-updates";
import { DesktopRuntimeManager } from "./runtime/runtime-manager";
import { validateSidecarArtifact } from "./runtime/sidecar-artifact";
import { focusPrimaryWindow } from "./security/apply-window-security";
import { DesktopAdditionalWindows } from "./windows/additional-windows";
import { DesktopProjectTabsStore } from "./windows/desktop-project-tabs-store";
import { LIFECYCLE_SCHEME } from "./windows/lifecycle-protocol";
import { connectResourceLinks } from "./windows/resource-links";
import { DesktopWindowController, type WorkbenchLoadFailure } from "./windows/window-controller";
import { DesktopWorkbenchStateStore } from "./windows/workbench-state-store";

const startupMarks = [{ name: "imports", at: Date.now(), uptime: process.uptime() }];
const markStartup = (name: string) => startupMarks.push({ name, at: Date.now(), uptime: process.uptime() });
const logger = createLogger({ component: "desktop", level: "info", service: "pstdio-desktop", sync: true });
observeDesktopFailures(logger);
const descriptorPath = resolvePstdioRuntimeDescriptorPath();
const externalRuntime = process.env.PSTDIO_DESKTOP_EXTERNAL_RUNTIME === "1";
const projectTabs = new DesktopProjectTabsStore(join(app.getPath("userData"), "project-tabs.json"));
const workbenchState = new DesktopWorkbenchStateStore(join(app.getPath("userData"), "workbench-state.json"));

// On Linux, large retained workbenches leave substantial spare heap between collections.
// Ask V8 for less growth headroom without capping project size or overriding caller flags.
if (process.platform === "linux" && !app.commandLine.hasSwitch("js-flags")) {
  app.commandLine.appendSwitch("js-flags", "--heap-growing-percent=30");
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: LIFECYCLE_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
  },
]);

let state: DesktopState = initialDesktopState;
let windowController: DesktopWindowController | null = null;
const additionalWindows = new DesktopAdditionalWindows();
const workbenchWindows = () => (windowController ? [windowController, ...additionalWindows.list()] : []);
const performanceMonitor = createDesktopPerformanceMonitor({
  windows: () => ({
    ownedFrames: () => workbenchWindows().flatMap((controller) => controller.ownedFrames()),
    runtimeOrigin: () => windowController?.runtimeOrigin() ?? null,
  }),
  backend: () => {
    const descriptor = runtimeManager.runtime?.descriptor;
    const identity = runtimeManager.processIdentity;
    if (!identity) return null;
    return {
      id: identity.instanceId,
      pid: identity.pid,
      origin: descriptor?.origin ?? null,
      token: descriptor?.token ?? null,
      scope: "local",
    };
  },
  logEndpointFailure: (error) => {
    logger.warn({ event: "desktop.performance.endpoint.failed", err: error }, "Performance endpoint failed");
  },
});
const desktopUpdates = createDesktopUpdates(logger, () => windowController?.notifyUpdate());

const setState = (next: DesktopState) => {
  state = next;
  windowController?.updateState(next);
  setApplicationCommandsEnabled(Menu.getApplicationMenu(), next.kind === "workbench");
  logger.info({ event: "desktop.state.changed", state: next.kind }, "Desktop lifecycle state changed");
};

const runtimeManager = new DesktopRuntimeManager({
  descriptorPath,
  externalRuntime,
  resolveSidecarPath: (signal) =>
    validateSidecarArtifact({
      signal,
      resourcesPath: process.resourcesPath,
      platform: process.platform,
      arch: process.arch,
      appVersion: app.getVersion(),
    }),
  onPhase: (phase) => setState({ kind: "starting", phase }),
  onIntentionalShutdown: () => {
    // Once desktop has requested shutdown, its quit flow owns when the window closes.
    if (quitFlow.isQuitting()) return;
    setState({ kind: "closing" });
    void windowController?.showLifecycle().catch((error) => {
      logger.warn({ event: "desktop.closing.unavailable", err: error }, "Closing interface unavailable");
    });
    void runtimeManager.waitForExit().then(() => quitFlow.finishQuit());
  },
  onUnexpectedExit: (detail) => {
    if (quitFlow.isQuitting() || state.kind === "closing" || state.kind === "detached") return;
    additionalWindows.closeAll();
    void runtimeRecovery.recover(new Error(detail));
  },
});

const quitFlow = createQuitFlow({
  runtimeManager,
  getState: () => state,
  setState,
  showLifecycle: async () => {
    await windowController?.showLifecycle();
  },
  showQuitConfirmation: async (descriptor) => {
    focusPrimaryWindow(windowController?.window ?? null);
    await windowController?.showQuitConfirmation(descriptor);
  },
  askToCancelActiveWork,
  flushBeforeQuit: async () => {
    await Promise.all([projectTabs.flush(), performanceMonitor.stop()]);
    workbenchState.flush();
  },
  quitApp: (intent) => {
    if (intent !== "install-update") {
      app.quit();
      return;
    }
    desktopUpdates.install();
  },
  recoveryError,
  logError: (error) => {
    logger.error({ event: "desktop.quit.failed", err: error }, "Desktop quit failed");
  },
});

const presentRecovery = createRecoveryPresentation({
  showLifecycle: () => windowController!.showLifecycle(),
  showNative: showNativeRecovery,
  openLogs: () => shell.showItemInFolder(resolveDefaultLogPath()),
  retry: () => {
    void runtimeRecovery.start();
  },
  quit: () => quitFlow.requestQuit(),
  isQuitting: () => quitFlow.isQuitting() || state.kind === "closing" || state.kind === "detached",
});

const runtimeRecovery = createRuntimeRecovery({
  canRestart: () => !externalRuntime && !quitFlow.isQuitting() && state.kind === "workbench",
  start: async () => {
    setState(initialDesktopState);
    const controller = windowController!;
    const previousOrigin = controller.runtimeOrigin();
    const runtime = await startWorkbench(controller, runtimeManager);
    if (previousOrigin && previousOrigin !== runtime.descriptor.origin) additionalWindows.closeAll();
    setState(
      transitionDesktopState(state, {
        type: "runtime_ready",
        runtime: {
          instanceId: runtime.descriptor.instanceId,
          origin: runtime.descriptor.origin,
          ownerType: runtime.descriptor.ownerType,
        },
      }),
    );
    markStartup("loaded");
    logger.info({ event: "desktop.startup.diagnostic", startupMarks }, "Temporary launch timings");
    desktopUpdates.notifyInstalled();
  },
  showFailure: async (error) => {
    if (quitFlow.isQuitting() || state.kind === "closing" || state.kind === "detached") return;
    logger.error({ event: "desktop.runtime.start.failed", err: error }, "Runtime start failed");
    setState({ kind: "recovery", error: recoveryError(error) });
    await presentRecovery(recoveryError(error));
  },
});

const showWorkbenchRecovery = (failure: WorkbenchLoadFailure) => {
  if (state.kind !== "workbench" && state.kind !== "confirming_active_work") return;
  logger.error({ event: "desktop.workbench.unavailable", ...failure }, "Workbench renderer unavailable");
  const error: DesktopRecoveryError = {
    code: "workbench_unavailable",
    message: "The workbench stopped. Retry to reopen it.",
    actions: ["retry", "open_logs", "quit"],
  };
  setState({ kind: "recovery", error });
  void presentRecovery(error).catch((err) => {
    logger.error({ event: "desktop.workbench.recovery.failed", err }, "Could not show workbench recovery");
  });
};

const bootstrap = async (links: ReturnType<typeof connectResourceLinks>) => {
  markStartup("ready");
  const cliSetup = createMacOSCliSetup((error) => {
    logger.error({ event: "desktop.cli.install.failed", err: error }, "CLI setup failed");
  });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      createApplicationMenuTemplate(
        process.platform,
        () => {
          void desktopUpdates.check();
        },
        (commandId) => {
          if (state.kind !== "workbench") return;
          const focused = BrowserWindow.getFocusedWindow();
          const controller = workbenchWindows().find(({ window }) => window === focused) ?? windowController;
          controller?.executeCommand(commandId);
        },
        cliSetup?.install,
        exportFromMenu(logger),
      ),
    ),
  );
  const preloadPath = join(import.meta.dirname, "preload.cjs");
  markStartup("window-start");
  windowController = await DesktopWindowController.create(
    preloadPath,
    () => workbenchState.getStartupAppearance(),
    showWorkbenchRecovery,
  );
  markStartup("window-created");
  windowController.window.on("close", (event) => {
    if (quitFlow.isQuitAllowed()) return;
    event.preventDefault();
    void quitFlow.requestQuit();
  });
  registerDesktopIpc({
    saveFile: (controller, input) =>
      createDeviceFileSaver((options) => dialog.showSaveDialog(controller.window, options))(input),
    chooseFolder: async (controller, input) => {
      const labels = (input ?? {}) as { title?: unknown; buttonLabel?: unknown };
      const result = await dialog.showOpenDialog(controller.window, {
        properties: ["openDirectory"],
        title: typeof labels.title === "string" ? labels.title : undefined,
        buttonLabel: typeof labels.buttonLabel === "string" ? labels.buttonLabel : undefined,
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    ipcMain,
    windows: workbenchWindows,
    appInfo: () => ({ platform: process.platform, version: app.getVersion() }),
    cancelQuit: quitFlow.cancelQuit,
    confirmQuit: quitFlow.confirmQuit,
    getState: () => state,
    getStartupAppearance: () => workbenchState.getStartupAppearance(),
    setStartupAppearance: (controller, value) =>
      controller.setStartupAppearance(workbenchState.setStartupAppearance(value)),
    retryRuntime: () => (quitFlow.isQuitting() ? Promise.resolve() : runtimeRecovery.start()),
    openLogs: () => shell.showItemInFolder(resolveDefaultLogPath()),
    revealInFinder: (path) => shell.showItemInFolder(path),
    exportDiagnostics,
    copyDiagnostics: () => {
      const runtime = runtimeManager.lastDescriptor;
      clipboard.writeText(
        formatDesktopDiagnostics(
          {
            appVersion: app.getVersion(),
            platform: process.platform,
            arch: process.arch,
            state: state.kind,
            startupPhase: state.kind === "starting" ? state.phase : undefined,
            startupError: state.kind === "recovery" ? state.error.code : undefined,
            runtimeOrigin: runtime?.origin,
            runtimePid: runtime?.pid,
            ownerType: runtime?.ownerType,
            logPath: resolveDefaultLogPath(),
            detail: runtimeManager.diagnosticsDetail(),
          },
          runtime ? [runtime.token, runtime.browserOwnerToken ?? ""] : [],
        ),
      );
    },
    checkForUpdates: desktopUpdates.check,
    takeUpdateNotice: desktopUpdates.takeNotice,
    restartToInstallUpdate: async () => {
      if (state.kind === "workbench" && desktopUpdates.canInstall()) await quitFlow.requestUpgrade();
    },
    updateChannel: desktopUpdates.channel,
    quitApp: quitFlow.requestQuit,
    getWorkbenchState: () => workbenchState.getState(),
    getProjectTabs: (controller) => additionalWindows.getTabs(controller) ?? projectTabs.getProjectTabs(),
    setProjectTabs: async (controller, value) => {
      if (additionalWindows.setTabs(controller, value)) return;
      const { projectIds } = await projectTabs.setProjectTabs(value);
      // Offer the pst command once the person has a project, so the first launch asks for nothing.
      if (projectIds.length > 0) void cliSetup?.offerOnce();
    },
    openWindow: async (controller, launch) => {
      const descriptor = runtimeManager.runtime?.descriptor;
      if (state.kind !== "workbench" || !descriptor || quitFlow.isQuitting()) {
        throw new Error("Wait for the workbench to be ready before opening a window");
      }
      await additionalWindows.open(controller, descriptor, workbenchState.getStartupAppearance(), launch);
    },
    takeResourceLink: links.take,
    takeWindowLaunch: (controller) => additionalWindows.takeLaunch(controller),
    confirmProjectWindow: (controller) => additionalWindows.confirmProjectWindow(controller),
    setWorkbenchItem: (key, value, changedProperty) => {
      const current = workbenchState.setItem(key, value, changedProperty);
      if (changedProperty !== undefined || key === "pstdio.locale") {
        for (const window of [windowController, ...additionalWindows.list()]) {
          window?.notifyWorkbenchItemChanged(key, current);
        }
      }
    },
    reportWorkbenchError: (controller, report) => {
      const descriptor = runtimeManager.lastDescriptor;
      const details = workbenchErrorDetails(
        report,
        descriptor ? [descriptor.token, descriptor.browserOwnerToken ?? ""] : [],
      );
      if (!details) return;
      logger.error(details, "Workbench render failed");
      if (!details.projectId) {
        if (controller !== windowController) {
          controller.window.close();
          return;
        }
        controller.markWorkbenchFailed();
        const error = new Error("workbench_unavailable: The workbench could not open. Retry to reopen it.");
        const aborted = controller.abortWorkbenchStartup(error);
        if (state.kind === "starting") {
          // Startup can preserve a more specific runtime failure before revealing recovery.
          if (!aborted) void runtimeRecovery.recover(error);
        } else {
          // A failed dashboard has recovery actions in the lifecycle window, even when it was loading for Quit.
          showWorkbenchRecovery({ reason: "render_failed" });
        }
      }
    },
    performance: performanceMonitor,
  });
  void performanceMonitor.start();
  markStartup("start");
  await runtimeRecovery.start();
  desktopUpdates.startBackgroundChecks();
};

const installerEvent = app.isPackaged ? windowsInstallerEvent(process.platform, process.argv) : null;
if (installerEvent) {
  void runWindowsInstallerEvent(installerEvent, process.execPath, process.resourcesPath, app).then(
    () => app.exit(0),
    (error) => {
      logger.error({ event: "desktop.install.failed", err: error }, "Desktop installation failed");
      app.exit(1);
    },
  );
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (process.platform === "win32") app.setAppUserModelId("com.squirrel.PromptStudio.PromptStudio");
  const links = connectResourceLinks(app, process.argv, () => windowController, additionalWindows.forProject);
  // Closing the window flushes the renderer's last layout writes after finishQuit.
  app.on("will-quit", () => workbenchState.flush());
  app.on("before-quit", (event) => {
    if (quitFlow.isQuitAllowed()) return;
    event.preventDefault();
    void quitFlow.requestQuit();
  });
  app.on("activate", () => focusPrimaryWindow(windowController?.window ?? null));
  markStartup("waiting");
  void app.whenReady().then(() => bootstrap(links));
}
