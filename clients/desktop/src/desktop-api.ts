import type {
  ResourceRef,
  WebviewFilesDownloadParams,
  WebviewFilesSaveResult,
} from "pstdio-api-contracts/extension-kernel";
import type { PerformanceRecordingExport, PerformanceSnapshot } from "pstdio-api-contracts/performance-diagnostics";
import type { UpdateChannel } from "pstdio-paths";
import type { DesktopState } from "./lifecycle/lifecycle-machine";

export interface DesktopAppInfo {
  platform: string;
  version: string;
}

/** Every saved dashboard workbench value, keyed by its browser storage key. */
export interface DesktopWorkbenchState {
  values: Record<string, string>;
}

/**
 * The theme the workbench last showed. Lifecycle screens use it before the runtime
 * and its extensions start, because contributed theme colors are not available then.
 */
export interface DesktopStartupAppearance {
  themeId: string;
  mode: "light" | "dark";
  /** Theme token overrides keyed by token path, such as `colors.bg`. */
  tokens: Record<string, string>;
  backgroundColor: string;
}

export interface DesktopProjectTabsState {
  projectIds: string[];
}

export interface DesktopWindowLaunch {
  projectId: string;
  /** Serialized workbench tab target. Only the dashboard interprets it. */
  tab?: string;
  /** Saved view state for a project moving out of its source window. */
  projectState?: Record<string, string>;
}

export type DesktopUpdatePhase = "checking" | "downloading";

export type DesktopUpdateOutcome = { level: "info" | "error"; title: string; message?: string };

export type DesktopUpgradeAvailability = { version: string };

export type DesktopUpdateNotice =
  | DesktopUpdateOutcome
  | {
      kind: "progress";
      title?: string | null;
      outcome?: DesktopUpdateOutcome;
      installed?: DesktopUpdateOutcome;
      upgrade?: DesktopUpgradeAvailability | null;
    };

export interface DesktopChooseFolderInput {
  title?: string;
  buttonLabel?: string;
}

export interface PromptStudioDesktopApi {
  notifications: import("pstdio-api-contracts").DesktopNotificationBridge;
  saveFile: (input: WebviewFilesDownloadParams) => Promise<WebviewFilesSaveResult>;
  cancelQuit: () => Promise<void>;
  confirmQuit: () => Promise<void>;
  getAppInfo: () => Promise<DesktopAppInfo>;
  getStartupAppearance: () => Promise<DesktopStartupAppearance | null>;
  onStartupAppearance: (listener: (appearance: DesktopStartupAppearance) => void) => () => void;
  setStartupAppearance: (appearance: DesktopStartupAppearance) => Promise<void>;
  getStartupState: () => Promise<DesktopState>;
  onStartupState: (listener: (state: DesktopState) => void) => () => void;
  onCommand: (listener: (commandId: string) => void) => () => void;
  retryRuntime: () => Promise<void>;
  openLogs: () => Promise<void>;
  revealInFinder: (path: string) => Promise<void>;
  /** Opens the system folder dialog. Resolves to the chosen absolute path, or `null` when the person cancels. */
  chooseFolder: (input?: DesktopChooseFolderInput) => Promise<string | null>;
  exportDiagnostics: () => Promise<void>;
  copyDiagnostics: () => Promise<void>;
  checkForUpdates: () => Promise<void>;
  restartToInstallUpdate: () => Promise<void>;
  takeUpdateNotice: () => Promise<DesktopUpdateNotice | undefined>;
  onUpdateNotice: (listener: () => void) => () => void;
  /** The chosen update channel, or `null` when this app cannot change it (Windows and source builds). */
  getUpdateChannel: () => Promise<UpdateChannel | null>;
  setUpdateChannel: (channel: UpdateChannel) => Promise<void>;
  quitApp: () => Promise<void>;
  openWindow: (launch: DesktopWindowLaunch) => Promise<void>;
  takeResourceLink: () => Promise<ResourceRef | undefined>;
  onResourceLink: (listener: () => void) => () => void;
  takeWindowLaunch: () => Promise<DesktopWindowLaunch | null>;
  confirmProjectWindow: () => Promise<void>;
  getWorkbenchState: () => Promise<DesktopWorkbenchState>;
  getProjectTabs: () => Promise<DesktopProjectTabsState>;
  setProjectTabs: (state: DesktopProjectTabsState) => Promise<void>;
  setWorkbenchItem: (key: string, value: string | null, changedProperty?: string) => Promise<void>;
  onWorkbenchItemChanged: (listener: (key: string, value: string | null) => void) => () => void;
  reportWorkbenchError: (report: unknown) => Promise<void>;
  getPerformanceMonitoring: () => Promise<boolean>;
  retainPerformanceCapture: (id: string, monitoring?: boolean) => Promise<void>;
  releasePerformanceCapture: (id: string) => Promise<void>;
  setPerformanceMonitoring: (enabled: boolean) => Promise<void>;
  getPerformanceSnapshot: () => Promise<PerformanceSnapshot | null>;
  getPerformanceRecordings: () => Promise<PerformanceRecordingExport | null>;
  reportSlowFrames: (report: unknown) => Promise<void>;
  reportRendererState: (report: unknown) => Promise<void>;
}

export const DESKTOP_CHANNELS = {
  notificationRead: "pstdio:desktop:notification-read",
  notificationSave: "pstdio:desktop:notification-save",
  notificationTest: "pstdio:desktop:notification-test",
  notificationSubmit: "pstdio:desktop:notification-submit",
  notificationActivate: "pstdio:desktop:notification-activate",
  notificationDecision: "pstdio:desktop:notification-decision",
  notificationUnavailable: "pstdio:desktop:notification-unavailable",
  notificationOpen: "pstdio:desktop:notification-open",
  notificationChange: "pstdio:desktop:notification-change",
  saveFile: "pstdio:desktop:save-file",
  command: "pstdio:desktop:command",
  isFullScreen: "pstdio:desktop:is-full-screen",
  fullScreenChanged: "pstdio:desktop:full-screen-changed",
  titleBarAppearance: "pstdio:desktop:title-bar-appearance",
  titleBarGeometry: "pstdio:desktop:title-bar-geometry",
  requestTitleBarGeometry: "pstdio:desktop:request-title-bar-geometry",
  titleBarGeometryChanged: "pstdio:desktop:title-bar-geometry-changed",
  cancelQuit: "pstdio:desktop:cancel-quit",
  confirmQuit: "pstdio:desktop:confirm-quit",
  appInfo: "pstdio:desktop:app-info",
  getStartupAppearance: "pstdio:desktop:get-startup-appearance",
  startupAppearanceChanged: "pstdio:desktop:startup-appearance-changed",
  setStartupAppearance: "pstdio:desktop:set-startup-appearance",
  startupState: "pstdio:desktop:startup-state",
  startupStateChanged: "pstdio:desktop:startup-state-changed",
  retryRuntime: "pstdio:desktop:retry-runtime",
  openLogs: "pstdio:desktop:open-logs",
  revealInFinder: "pstdio:desktop:reveal-in-finder",
  chooseFolder: "pstdio:desktop:choose-folder",
  exportDiagnostics: "pstdio:desktop:export-diagnostics",
  copyDiagnostics: "pstdio:desktop:copy-diagnostics",
  checkForUpdates: "pstdio:desktop:check-for-updates",
  restartToInstallUpdate: "pstdio:desktop:restart-to-install-update",
  takeUpdateNotice: "pstdio:desktop:take-update-notice",
  updateNotice: "pstdio:desktop:update-notice",
  getUpdateChannel: "pstdio:desktop:get-update-channel",
  setUpdateChannel: "pstdio:desktop:set-update-channel",
  quitApp: "pstdio:desktop:quit-app",
  openWindow: "pstdio:desktop:open-window",
  resourceLink: "pstdio:desktop:resource-link",
  takeResourceLink: "pstdio:desktop:take-resource-link",
  takeWindowLaunch: "pstdio:desktop:take-window-launch",
  confirmProjectWindow: "pstdio:desktop:confirm-project-window",
  getWorkbenchState: "pstdio:desktop:get-workbench-state",
  getProjectTabs: "pstdio:desktop:get-project-tabs",
  setProjectTabs: "pstdio:desktop:set-project-tabs",
  setWorkbenchItem: "pstdio:desktop:set-workbench-item",
  workbenchItemChanged: "pstdio:desktop:workbench-item-changed",
  reportWorkbenchError: "pstdio:desktop:report-workbench-error",
  getPerformanceMonitoring: "pstdio:desktop:get-performance-monitoring",
  retainPerformanceCapture: "pstdio:desktop:retain-performance-capture",
  releasePerformanceCapture: "pstdio:desktop:release-performance-capture",
  setPerformanceMonitoring: "pstdio:desktop:set-performance-monitoring",
  getPerformanceSnapshot: "pstdio:desktop:get-performance-snapshot",
  getPerformanceRecordings: "pstdio:desktop:get-performance-recordings",
  reportSlowFrames: "pstdio:desktop:report-slow-frames",
  reportRendererState: "pstdio:desktop:report-renderer-state",
} as const;
