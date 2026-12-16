import { contextBridge, ipcRenderer, webFrame } from "electron";
import type { UpdateChannel } from "pstdio-paths";
import {
  DESKTOP_CHANNELS,
  type DesktopProjectTabsState,
  type DesktopStartupAppearance,
  type DesktopWindowLaunch,
  type PromptStudioDesktopApi,
} from "./desktop-api";
import type { DesktopState } from "./lifecycle/lifecycle-machine";
import { installTitleBarGeometry } from "./windows/install-title-bar-geometry";
import { observeTitleBarAppearance } from "./windows/observe-title-bar-appearance";

// Bundle failures happen before the dashboard can install its own error reporting.
if (window.location.protocol === "http:" || window.location.protocol === "https:") {
  let reportedStartupFailure = false;
  window.addEventListener(
    "error",
    (event) => {
      if (reportedStartupFailure || document.getElementById("root")?.hasChildNodes()) return;
      const scriptFailed = event.target instanceof HTMLScriptElement;
      if (!scriptFailed && !(event instanceof ErrorEvent)) return;
      reportedStartupFailure = true;
      void ipcRenderer.invoke(DESKTOP_CHANNELS.reportWorkbenchError, {
        message: scriptFailed ? "The workbench app files could not load." : event.message,
      });
    },
    true,
  );
}

if (process.platform === "darwin") {
  const applyFullScreen = (fullScreen: boolean) => {
    document.documentElement.toggleAttribute("data-window-full-screen", fullScreen);
  };
  ipcRenderer.on(DESKTOP_CHANNELS.fullScreenChanged, (_event, fullScreen: boolean) => applyFullScreen(fullScreen));
  window.addEventListener(
    "DOMContentLoaded",
    () => {
      void ipcRenderer.invoke(DESKTOP_CHANNELS.isFullScreen).then(applyFullScreen);
    },
    { once: true },
  );
}

if (process.platform !== "darwin") {
  window.addEventListener(
    "DOMContentLoaded",
    () => {
      const stopGeometry = installTitleBarGeometry();
      const stop = observeTitleBarAppearance((appearance) => {
        void ipcRenderer.invoke(DESKTOP_CHANNELS.titleBarAppearance, {
          ...appearance,
          height: Math.round(appearance.height * webFrame.getZoomFactor()),
        });
      });
      window.addEventListener(
        "unload",
        () => {
          stop();
          stopGeometry();
        },
        { once: true },
      );
    },
    { once: true },
  );
}

const desktopApi: PromptStudioDesktopApi = Object.freeze({
  saveFile: (input: Parameters<PromptStudioDesktopApi["saveFile"]>[0]) =>
    ipcRenderer.invoke(DESKTOP_CHANNELS.saveFile, input),
  cancelQuit: () => ipcRenderer.invoke(DESKTOP_CHANNELS.cancelQuit),
  confirmQuit: () => ipcRenderer.invoke(DESKTOP_CHANNELS.confirmQuit),
  getAppInfo: () => ipcRenderer.invoke(DESKTOP_CHANNELS.appInfo),
  getStartupAppearance: () => ipcRenderer.invoke(DESKTOP_CHANNELS.getStartupAppearance),
  onStartupAppearance: (listener: (appearance: DesktopStartupAppearance) => void) => {
    const receive = (_event: Electron.IpcRendererEvent, appearance: DesktopStartupAppearance) => listener(appearance);
    ipcRenderer.on(DESKTOP_CHANNELS.startupAppearanceChanged, receive);
    return () => {
      ipcRenderer.removeListener(DESKTOP_CHANNELS.startupAppearanceChanged, receive);
    };
  },
  setStartupAppearance: (appearance: DesktopStartupAppearance) =>
    ipcRenderer.invoke(DESKTOP_CHANNELS.setStartupAppearance, appearance),
  getStartupState: () => ipcRenderer.invoke(DESKTOP_CHANNELS.startupState),
  onStartupState: (listener: (state: DesktopState) => void) => {
    const receive = (_event: Electron.IpcRendererEvent, state: DesktopState) => listener(state);
    ipcRenderer.on(DESKTOP_CHANNELS.startupStateChanged, receive);
    return () => {
      ipcRenderer.removeListener(DESKTOP_CHANNELS.startupStateChanged, receive);
    };
  },
  onCommand: (listener: (commandId: string) => void) => {
    const receive = (_event: Electron.IpcRendererEvent, commandId: string) => listener(commandId);
    ipcRenderer.on(DESKTOP_CHANNELS.command, receive);
    return () => {
      ipcRenderer.removeListener(DESKTOP_CHANNELS.command, receive);
    };
  },
  retryRuntime: () => ipcRenderer.invoke(DESKTOP_CHANNELS.retryRuntime),
  openLogs: () => ipcRenderer.invoke(DESKTOP_CHANNELS.openLogs),
  revealInFinder: (path: string) => ipcRenderer.invoke(DESKTOP_CHANNELS.revealInFinder, path),
  chooseFolder: (input?: Parameters<PromptStudioDesktopApi["chooseFolder"]>[0]) =>
    ipcRenderer.invoke(DESKTOP_CHANNELS.chooseFolder, input),
  exportDiagnostics: () => ipcRenderer.invoke(DESKTOP_CHANNELS.exportDiagnostics),
  copyDiagnostics: () => ipcRenderer.invoke(DESKTOP_CHANNELS.copyDiagnostics),
  checkForUpdates: () => ipcRenderer.invoke(DESKTOP_CHANNELS.checkForUpdates),
  restartToInstallUpdate: () => ipcRenderer.invoke(DESKTOP_CHANNELS.restartToInstallUpdate),
  takeUpdateNotice: () => ipcRenderer.invoke(DESKTOP_CHANNELS.takeUpdateNotice),
  onUpdateNotice: (listener: () => void) => {
    const receive = () => listener();
    ipcRenderer.on(DESKTOP_CHANNELS.updateNotice, receive);
    return () => {
      ipcRenderer.removeListener(DESKTOP_CHANNELS.updateNotice, receive);
    };
  },
  getUpdateChannel: () => ipcRenderer.invoke(DESKTOP_CHANNELS.getUpdateChannel),
  setUpdateChannel: (channel: UpdateChannel) => ipcRenderer.invoke(DESKTOP_CHANNELS.setUpdateChannel, channel),
  quitApp: () => ipcRenderer.invoke(DESKTOP_CHANNELS.quitApp),
  openWindow: (launch: DesktopWindowLaunch) => ipcRenderer.invoke(DESKTOP_CHANNELS.openWindow, launch),
  takeResourceLink: () => ipcRenderer.invoke(DESKTOP_CHANNELS.takeResourceLink),
  onResourceLink: (listener: () => void) => {
    const receive = () => listener();
    ipcRenderer.on(DESKTOP_CHANNELS.resourceLink, receive);
    return () => {
      ipcRenderer.removeListener(DESKTOP_CHANNELS.resourceLink, receive);
    };
  },
  takeWindowLaunch: () => ipcRenderer.invoke(DESKTOP_CHANNELS.takeWindowLaunch),
  confirmProjectWindow: () => ipcRenderer.invoke(DESKTOP_CHANNELS.confirmProjectWindow),
  getWorkbenchState: () => ipcRenderer.invoke(DESKTOP_CHANNELS.getWorkbenchState),
  getProjectTabs: () => ipcRenderer.invoke(DESKTOP_CHANNELS.getProjectTabs),
  setProjectTabs: (state: DesktopProjectTabsState) => ipcRenderer.invoke(DESKTOP_CHANNELS.setProjectTabs, state),
  setWorkbenchItem: (key: string, value: string | null, changedProperty?: string) =>
    ipcRenderer.invoke(DESKTOP_CHANNELS.setWorkbenchItem, key, value, changedProperty),
  onWorkbenchItemChanged: (listener: (key: string, value: string | null) => void) => {
    const receive = (_event: Electron.IpcRendererEvent, key: string, value: string | null) => listener(key, value);
    ipcRenderer.on(DESKTOP_CHANNELS.workbenchItemChanged, receive);
    return () => {
      ipcRenderer.removeListener(DESKTOP_CHANNELS.workbenchItemChanged, receive);
    };
  },
  reportWorkbenchError: (report: unknown) => ipcRenderer.invoke(DESKTOP_CHANNELS.reportWorkbenchError, report),
  getPerformanceMonitoring: () => ipcRenderer.invoke(DESKTOP_CHANNELS.getPerformanceMonitoring),
  setPerformanceMonitoring: (enabled: boolean) =>
    ipcRenderer.invoke(DESKTOP_CHANNELS.setPerformanceMonitoring, enabled),
  retainPerformanceCapture: (id: string, monitoring?: boolean) =>
    ipcRenderer.invoke(DESKTOP_CHANNELS.retainPerformanceCapture, id, monitoring),
  releasePerformanceCapture: (id: string) => ipcRenderer.invoke(DESKTOP_CHANNELS.releasePerformanceCapture, id),
  getPerformanceSnapshot: () => ipcRenderer.invoke(DESKTOP_CHANNELS.getPerformanceSnapshot),
  getPerformanceRecordings: () => ipcRenderer.invoke(DESKTOP_CHANNELS.getPerformanceRecordings),
  reportSlowFrames: (report: unknown) => ipcRenderer.invoke(DESKTOP_CHANNELS.reportSlowFrames, report),
  reportRendererState: (report: unknown) => ipcRenderer.invoke(DESKTOP_CHANNELS.reportRendererState, report),
});

contextBridge.exposeInMainWorld("promptStudioDesktop", desktopApi);

if (location.protocol === "http:" && process.isMainFrame) {
  const report = (type: number, time: number, ...data: number[]) =>
    ipcRenderer.send("diagnostic-reopen", type, performance.timeOrigin + time, data);
  report(0, performance.now(), performance.now());
  window.addEventListener("DOMContentLoaded", () => report(1, performance.now()));
  for (const [k, type] of ["pointerdown", "click", "keydown", "input"].entries()) {
    document.addEventListener(type, (e) => report(2 + k, e.timeStamp, performance.now() - e.timeStamp), true);
  }
  let last = 0;
  function tick(time: number) {
    if (time - last > 45) report(6, time, time - last, performance.now() - time);
    last = time;
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  new PerformanceObserver((batch) => {
    for (const entry of batch.getEntries()) {
      const frame = entry as PerformanceEntry & {
        renderStart: number;
        styleAndLayoutStart: number;
        scripts: { duration: number; forcedStyleAndLayoutDuration: number }[];
      };
      report(
        7,
        frame.startTime,
        frame.duration,
        frame.renderStart - frame.startTime,
        frame.styleAndLayoutStart - frame.startTime,
        frame.scripts.reduce((n, s) => n + s.duration, 0),
        frame.scripts.reduce((n, s) => n + s.forcedStyleAndLayoutDuration, 0),
      );
    }
  }).observe({ type: "long-animation-frame", buffered: true });
  new PerformanceObserver((batch) => {
    for (const entry of batch.getEntries()) {
      if (entry.duration > 100)
        report(8, entry.startTime, entry.duration, (entry as PerformanceResourceTiming).decodedBodySize);
    }
  }).observe({ type: "resource", buffered: true });
}
