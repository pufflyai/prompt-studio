import { isAbsolute } from "node:path";
import type { IpcMain, IpcMainInvokeEvent } from "electron";
import type { ResourceRef } from "pst-api-contracts/extension-kernel";
import { isUpdateChannel, type UpdateChannel } from "pst-paths";
import type {
  DesktopProjectTabsState,
  DesktopStartupAppearance,
  DesktopUpdateNotice,
  DesktopWindowLaunch,
  DesktopWorkbenchState,
} from "../desktop-api";
import { DESKTOP_CHANNELS } from "../desktop-api";
import type { DesktopState } from "../lifecycle/lifecycle-machine";
import { type NotificationOptions, registerNotificationIpc } from "../notifications/ipc";
import { registerPerformanceCaptureIpc } from "../performance/performance-ipc";
import { isAllowedIpcSender } from "../security/ipc-security";
import { titleBarOverlayOptions } from "../windows/title-bar-appearance";
import type { DesktopWindowController } from "../windows/window-controller";
import { registerTitleBarGeometryIpc } from "./title-bar-geometry-ipc";

type DesktopIpcOptions = {
  notificationOptions?: NotificationOptions;
  saveFile: (controller: DesktopWindowController, input: unknown) => Promise<unknown>;
  chooseFolder: (controller: DesktopWindowController, input: unknown) => Promise<string | null>;
  appInfo: () => { platform: string; version: string };
  cancelQuit: () => Promise<void>;
  checkForUpdates: () => Promise<void>;
  restartToInstallUpdate: () => Promise<void>;
  takeUpdateNotice: (controller: DesktopWindowController) => DesktopUpdateNotice | undefined;
  updateChannel: {
    choice: () => UpdateChannel | null;
    set: (channel: UpdateChannel) => void;
  };
  confirmQuit: () => Promise<void>;
  exportDiagnostics: () => Promise<void>;
  copyDiagnostics: () => void;
  getState: () => DesktopState;
  getStartupAppearance: () => DesktopStartupAppearance | undefined;
  setStartupAppearance: (controller: DesktopWindowController, appearance: unknown) => void;
  getWorkbenchState: () => DesktopWorkbenchState;
  getProjectTabs: (controller: DesktopWindowController) => DesktopProjectTabsState | Promise<DesktopProjectTabsState>;
  setProjectTabs: (controller: DesktopWindowController, state: unknown) => Promise<void>;
  openWindow: (controller: DesktopWindowController, launch: unknown) => Promise<void>;
  takeResourceLink: (controller: DesktopWindowController) => ResourceRef | undefined;
  takeWindowLaunch: (controller: DesktopWindowController) => DesktopWindowLaunch | null;
  confirmProjectWindow: (controller: DesktopWindowController) => void;
  ipcMain: IpcMain;
  openLogs: () => void;
  revealInFinder: (path: string) => void;
  quitApp: () => Promise<void>;
  retryRuntime: () => Promise<void>;
  reportWorkbenchError: (controller: DesktopWindowController, report: unknown) => void;
  setWorkbenchItem: (key: string, value: string | null, changedProperty?: string) => void;
  windows: () => DesktopWindowController[];
  performance: {
    readonly enabled: boolean;
    setEnabled: (enabled: boolean) => Promise<void>;
    snapshot: () => unknown;
    recordings?: () => unknown;
    retainCapture?: (monitoring?: boolean) => Promise<() => Promise<void>>;
    reportFrames: (report: unknown) => void;
    reportRendererState: (report: unknown) => void;
  };
};

const windowForSender = (event: IpcMainInvokeEvent, options: DesktopIpcOptions) => {
  const senderFrame = event.senderFrame;
  const controller = options.windows().find((window) =>
    window.webContents().some((webContents) =>
      isAllowedIpcSender(
        {
          senderId: event.sender.id,
          senderFrameUrl: senderFrame?.url ?? "",
          isMainFrame: senderFrame === event.sender.mainFrame,
        },
        {
          expectedWebContentsId: webContents.id,
          lifecycleUrl: window.lifecycleUrl,
          runtimeOrigin: window.runtimeOrigin(),
        },
      ),
    ),
  );
  if (!controller) throw new Error("Rejected desktop IPC from an untrusted sender");
  return controller;
};

export const registerDesktopIpc = (options: DesktopIpcOptions) => {
  const handleWindow = (
    channel: string,
    action: (controller: DesktopWindowController, ...args: unknown[]) => unknown,
  ) => {
    options.ipcMain.handle(channel, (event, ...args) => {
      return action(windowForSender(event, options), ...args);
    });
  };
  const handle = (channel: string, action: (...args: unknown[]) => unknown) =>
    handleWindow(channel, (_controller, ...args) => action(...args));

  if (options.notificationOptions)
    registerNotificationIpc({
      ...options.notificationOptions,
      ipcMain: options.ipcMain,
      windows: options.windows,
      getProjectTabs: options.getProjectTabs,
      controller: (event) => {
        const controller = windowForSender(event, options);
        if (event.sender === controller.window.webContents)
          throw new Error("Desktop notifications require a workbench");
        return controller;
      },
    });
  handle(DESKTOP_CHANNELS.cancelQuit, options.cancelQuit);
  handleWindow(DESKTOP_CHANNELS.saveFile, options.saveFile);
  handleWindow(DESKTOP_CHANNELS.chooseFolder, options.chooseFolder);
  handleWindow(DESKTOP_CHANNELS.isFullScreen, (controller) => controller.window.isFullScreen());
  handleWindow(DESKTOP_CHANNELS.titleBarAppearance, (controller, appearance) =>
    controller.setTitleBarAppearance(titleBarOverlayOptions(appearance)),
  );
  handle(DESKTOP_CHANNELS.confirmQuit, options.confirmQuit);
  handle(DESKTOP_CHANNELS.appInfo, options.appInfo);
  handle(DESKTOP_CHANNELS.startupState, options.getState);
  handle(DESKTOP_CHANNELS.getStartupAppearance, () => options.getStartupAppearance() ?? null);
  handleWindow(DESKTOP_CHANNELS.setStartupAppearance, options.setStartupAppearance);
  handle(DESKTOP_CHANNELS.retryRuntime, options.retryRuntime);
  handle(DESKTOP_CHANNELS.openLogs, options.openLogs);
  handle(DESKTOP_CHANNELS.revealInFinder, (path) => {
    if (typeof path !== "string" || !isAbsolute(path) || path.includes("\0"))
      throw new Error("A valid absolute path is required.");
    options.revealInFinder(process.platform === "win32" ? path.replaceAll("/", "\\") : path);
  });
  handle(DESKTOP_CHANNELS.exportDiagnostics, options.exportDiagnostics);
  handle(DESKTOP_CHANNELS.copyDiagnostics, options.copyDiagnostics);
  handle(DESKTOP_CHANNELS.checkForUpdates, options.checkForUpdates);
  handle(DESKTOP_CHANNELS.restartToInstallUpdate, options.restartToInstallUpdate);
  handleWindow(DESKTOP_CHANNELS.takeUpdateNotice, options.takeUpdateNotice);
  handle(DESKTOP_CHANNELS.getUpdateChannel, options.updateChannel.choice);
  handle(DESKTOP_CHANNELS.setUpdateChannel, (channel) => {
    if (!isUpdateChannel(channel)) throw new Error("Invalid update channel");
    options.updateChannel.set(channel);
  });
  handle(DESKTOP_CHANNELS.quitApp, options.quitApp);
  options.ipcMain.handle(DESKTOP_CHANNELS.openWindow, (event, launch) => {
    const controller = windowForSender(event, options);
    if (event.sender === controller.window.webContents) throw new Error("Open a window from the workbench");
    return options.openWindow(controller, launch);
  });
  options.ipcMain.handle(DESKTOP_CHANNELS.takeResourceLink, (event) => {
    const controller = windowForSender(event, options);
    return event.sender === controller.window.webContents ? undefined : options.takeResourceLink(controller);
  });
  options.ipcMain.handle(DESKTOP_CHANNELS.takeWindowLaunch, (event) => {
    const controller = windowForSender(event, options);
    return event.sender === controller.window.webContents ? null : options.takeWindowLaunch(controller);
  });
  options.ipcMain.handle(DESKTOP_CHANNELS.confirmProjectWindow, (event) => {
    const controller = windowForSender(event, options);
    if (event.sender !== controller.window.webContents) options.confirmProjectWindow(controller);
  });
  handle(DESKTOP_CHANNELS.getWorkbenchState, options.getWorkbenchState);
  handleWindow(DESKTOP_CHANNELS.getProjectTabs, options.getProjectTabs);
  handleWindow(DESKTOP_CHANNELS.setProjectTabs, options.setProjectTabs);
  handle(DESKTOP_CHANNELS.setWorkbenchItem, (key, value, changedProperty) => {
    if (typeof key !== "string" || !key || (typeof value !== "string" && value !== null)) {
      throw new Error("Invalid desktop workbench update");
    }
    if (changedProperty !== undefined && (typeof changedProperty !== "string" || value === null)) {
      throw new Error("Invalid desktop workbench preference update");
    }
    options.setWorkbenchItem(key, value, changedProperty);
  });
  handleWindow(DESKTOP_CHANNELS.reportWorkbenchError, options.reportWorkbenchError);
  handle(DESKTOP_CHANNELS.getPerformanceMonitoring, () => options.performance.enabled);
  handle(DESKTOP_CHANNELS.setPerformanceMonitoring, (enabled) => {
    if (typeof enabled !== "boolean") throw new Error("Invalid performance monitoring update");
    return options.performance.setEnabled(enabled);
  });
  handle(DESKTOP_CHANNELS.getPerformanceSnapshot, () => options.performance.snapshot());
  handle(DESKTOP_CHANNELS.getPerformanceRecordings, () => options.performance.recordings?.() ?? null);
  handle(DESKTOP_CHANNELS.reportSlowFrames, (report) => options.performance.reportFrames(report));
  handle(DESKTOP_CHANNELS.reportRendererState, (report) => options.performance.reportRendererState(report));

  const stopCaptureIpc = registerPerformanceCaptureIpc({
    ipcMain: options.ipcMain,
    assertSender: (event) => windowForSender(event, options),
    retain: (monitoring) => options.performance.retainCapture?.(monitoring) ?? Promise.resolve(async () => {}),
  });
  const stopTitleBarGeometryIpc = registerTitleBarGeometryIpc({
    ipcMain: options.ipcMain,
    windowForSender: (event) => {
      const controller = windowForSender(event, options);
      return { source: controller.window.webContents, webContents: controller.webContents() };
    },
  });
  return () => {
    stopTitleBarGeometryIpc();
    stopCaptureIpc();
    for (const channel of Object.values(DESKTOP_CHANNELS)) options.ipcMain.removeHandler(channel);
  };
};
