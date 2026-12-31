import { join } from "node:path";
import { BrowserWindow, session, shell, WebContentsView } from "electron";
import { createLogger } from "pst-logging";
import type { RuntimeDescriptor } from "pstdio/runtime";
import { DESKTOP_CHANNELS, type DesktopStartupAppearance } from "../desktop-api";
import type { DesktopState } from "../lifecycle/lifecycle-machine";
import type { OwnedFrame } from "../performance/process-attribution";
import { secureSession, secureWebContents } from "../security/apply-window-security";
import { createRuntimeLoginUrl } from "../security/runtime-session";
import { createSecureWindowOptions } from "../security/window-security";
import { LIFECYCLE_SCHEME, LIFECYCLE_URL, readLifecycleAsset } from "./lifecycle-protocol";
import { createStartupDocument, waitForStartupReadiness } from "./startup-document";
import type { TitleBarAppearance } from "./title-bar-appearance";
import { prepareWorkbenchDocument } from "./workbench-loading";

const WORKBENCH_PARTITION = "pstdio-workbench";
const logger = createLogger({ component: "desktop", level: "info", service: "pstdio-desktop", sync: true });

export type WorkbenchLoadFailure = { reason: string; exitCode?: number; errorCode?: number };

export class DesktopWindowController {
  #runtimeOrigin: string | null = null;
  #workbench: WebContentsView | null = null;
  #workbenchFailed = false;
  #workbenchLoad: Promise<void> | undefined;
  #workbenchStartup: AbortController | undefined;
  #workbenchRuntimeId: string | undefined;
  readonly #shown: Promise<void>;
  #lifecycle: ReturnType<typeof createStartupDocument>;
  readonly lifecycleUrl: string;
  readonly window: BrowserWindow;

  private constructor(
    private readonly preloadPath: string,
    appearance: DesktopStartupAppearance | undefined,
    private readonly onWorkbenchFailure?: (failure: WorkbenchLoadFailure) => void,
  ) {
    this.lifecycleUrl = LIFECYCLE_URL;
    this.window = new BrowserWindow({
      ...createSecureWindowOptions(preloadPath, WORKBENCH_PARTITION),
      // Painted before the lifecycle document, so the window never flashes another theme.
      ...(appearance ? { backgroundColor: appearance.backgroundColor } : {}),
    });
    this.#lifecycle = createStartupDocument(this.window.webContents);
    this.window.on("focus", () => this.syncLifecycleThrottling());
    this.window.on("blur", () => this.syncLifecycleThrottling());
    const visibilityChanged = () =>
      queueMicrotask(() => {
        if (!this.window.isDestroyed()) this.syncLifecycleThrottling();
      });
    this.window.on("show", visibilityChanged);
    this.window.on("hide", visibilityChanged);
    this.window.on("minimize", visibilityChanged);
    this.window.on("restore", visibilityChanged);
    secureWebContents(this.window.webContents, {
      lifecycleUrl: this.lifecycleUrl,
      runtimeOrigin: () => null,
      openExternal: (url) => shell.openExternal(url),
    });
    this.#shown = new Promise((resolve) => {
      // The document already contains the styled startup screen. Remaining
      // resources must not keep that screen behind a hidden native window.
      this.window.webContents.once("dom-ready", () => {
        this.window.show();
        // Native visibility and content paint are separate startup evidence. Record
        // the explicit show result here; renderer visibility also allows hidden windows.
        logger.info(
          { event: "desktop.window.ready", visible: this.window.isVisible() },
          "Desktop startup window is ready",
        );
        resolve();
      });
    });
    this.window.contentView.on("bounds-changed", () => this.resizeWorkbench());
    const updateFullScreen = () => {
      for (const contents of this.webContents()) {
        contents.send(DESKTOP_CHANNELS.fullScreenChanged, this.window.isFullScreen());
      }
    };
    this.window.on("enter-full-screen", updateFullScreen);
    this.window.on("leave-full-screen", updateFullScreen);
    this.window.on("closed", () => {
      this.#workbenchStartup?.abort(new Error("Desktop window closed"));
      this.#workbench?.webContents.close();
    });
  }

  static async create(
    preloadPath: string,
    startupAppearance: () => DesktopStartupAppearance | undefined,
    onWorkbenchFailure?: (failure: WorkbenchLoadFailure) => void,
    sessionOrigin?: () => string | null,
  ) {
    const rendererRoot = join(import.meta.dirname, "renderer");
    // The partition is memory-only; the lifecycle renderer stays mounted in the window.
    const workbenchSession = session.fromPartition(WORKBENCH_PARTITION, { cache: true });
    await workbenchSession.protocol.handle(LIFECYCLE_SCHEME, (request) =>
      readLifecycleAsset(request.url, rendererRoot, startupAppearance()),
    );
    const controller = new DesktopWindowController(preloadPath, startupAppearance(), onWorkbenchFailure);
    secureSession(workbenchSession, sessionOrigin ?? (() => controller.runtimeOrigin()));
    return controller;
  }

  createAdditional(
    appearance: DesktopStartupAppearance | undefined,
    onWorkbenchFailure: (failure: WorkbenchLoadFailure) => void,
  ) {
    return new DesktopWindowController(this.preloadPath, appearance, onWorkbenchFailure);
  }

  runtimeOrigin() {
    return this.#runtimeOrigin;
  }

  webContents() {
    return [this.window.webContents, ...(this.#workbench ? [this.#workbench.webContents] : [])];
  }

  // Every frame in the windows this controller owns, with the process that hosts it.
  ownedFrames() {
    const owners = [
      { owner: "startup" as const, contents: this.window.webContents },
      ...(this.#workbench ? [{ owner: "workbench" as const, contents: this.#workbench.webContents }] : []),
    ];
    return owners.flatMap(({ owner, contents }) => {
      if (contents.isDestroyed()) return [];
      const mainFrame = contents.mainFrame;
      // Frames replaced by a navigation stay in the tree until their unload ends.
      return mainFrame.framesInSubtree
        .filter((frame) => !frame.detached)
        .map(
          (frame): OwnedFrame => ({
            owner,
            isMainFrame: frame === mainFrame,
            osProcessId: frame.osProcessId,
            url: frame.url,
          }),
        );
    });
  }

  updateState(state: DesktopState) {
    // The workbench shows the quit confirmation; the lifecycle page shows every other state.
    for (const contents of this.webContents()) {
      if (!contents.isDestroyed() && !contents.isCrashed()) contents.send(DESKTOP_CHANNELS.startupStateChanged, state);
    }
  }

  setStartupAppearance(appearance: DesktopStartupAppearance) {
    this.window.setBackgroundColor(appearance.backgroundColor);
    this.window.webContents.send(DESKTOP_CHANNELS.startupAppearanceChanged, appearance);
  }

  notifyResourceLink() {
    const contents = this.#workbench?.webContents;
    if (contents && !contents.isDestroyed() && !contents.isCrashed()) contents.send(DESKTOP_CHANNELS.resourceLink);
  }

  notifyUpdate() {
    const contents = this.#workbench?.webContents;
    if (contents && !contents.isDestroyed()) contents.send(DESKTOP_CHANNELS.updateNotice);
  }

  notifyWorkbenchItemChanged(key: string, value: string | null) {
    const contents = this.#workbench?.webContents;
    if (contents && !contents.isDestroyed() && !contents.isCrashed()) {
      contents.send(DESKTOP_CHANNELS.workbenchItemChanged, key, value);
    }
  }

  executeCommand(commandId: string) {
    const contents = this.#workbench?.webContents;
    if (contents && !contents.isDestroyed()) contents.send(DESKTOP_CHANNELS.command, commandId);
  }

  async setTitleBarAppearance(appearance: TitleBarAppearance) {
    if (process.platform === "darwin") return;
    // Updating the hidden native overlay can suppress ready-to-show (ADR 0021).
    await this.#shown;
    if (!this.window.isDestroyed()) this.window.setTitleBarOverlay(appearance);
  }

  private resizeWorkbench() {
    // Native window resize events can arrive before the content view has been laid out.
    const { width, height } = this.window.contentView.getBounds();
    this.#workbench?.setBounds({ x: 0, y: 0, width, height });
  }

  private syncLifecycleThrottling() {
    // A revealed startup/recovery surface must paint promptly even without focus.
    // Hidden/minimized windows retain the normal background resource policy.
    this.window.webContents.setBackgroundThrottling(
      !this.window.isVisible() ||
        this.window.isMinimized() ||
        (Boolean(this.#workbench?.getVisible()) && !this.window.isFocused()),
    );
  }

  markWorkbenchFailed() {
    this.#workbenchFailed = true;
  }

  private createWorkbench() {
    if (this.#workbench) {
      this.window.contentView.removeChildView(this.#workbench);
      this.#workbench.webContents.close();
    }
    this.#workbenchFailed = false;
    const view = new WebContentsView({
      webPreferences: createSecureWindowOptions(this.preloadPath, WORKBENCH_PARTITION).webPreferences,
    });
    this.#workbench = view;
    secureWebContents(view.webContents, {
      lifecycleUrl: this.lifecycleUrl,
      runtimeOrigin: () => this.#runtimeOrigin,
      openExternal: (url) => shell.openExternal(url),
    });
    const reportFailure = (failure: WorkbenchLoadFailure) => {
      // Startup owns failures until the workbench is visible. A replaced or closed view has no window to recover.
      if (view === this.#workbench && view.getVisible() && !this.window.isDestroyed()) {
        this.onWorkbenchFailure?.(failure);
      }
    };
    view.webContents.on("render-process-gone", (_event, details) => reportFailure(details));
    view.webContents.on("did-fail-load", (_event, errorCode, _description, _url, isMainFrame) => {
      if (isMainFrame && errorCode !== -3) reportFailure({ reason: "navigation_failed", errorCode });
    });
    view.setVisible(false);
    this.window.contentView.addChildView(view);
    this.resizeWorkbench();
    return view;
  }

  async showQuitConfirmation(descriptor: RuntimeDescriptor) {
    // The confirmation is a dialog inside the workbench. A missing, crashed, or outdated
    // workbench loads again and then reads the confirmation state, so quitting never
    // waits on a dialog nobody can see.
    const contents = this.#workbench?.webContents;
    // The URL can commit before the document finishes loading. Join that load before revealing the view.
    if (
      this.#workbenchLoad ||
      !this.#workbench ||
      this.#workbenchFailed ||
      !contents ||
      contents.isCrashed() ||
      new URL(contents.getURL() || "about:blank").origin !== descriptor.origin
    ) {
      await this.showWorkbench(descriptor);
      return;
    }
    this.#workbench.setVisible(true);
    this.syncLifecycleThrottling();
    this.#workbench.webContents.focus();
  }

  async showLifecycle() {
    // Recovery must not wait for a new renderer, JavaScript bundle, or theme initialization.
    this.#workbench?.setVisible(false);
    this.syncLifecycleThrottling();
    const loading =
      this.window.webContents.getURL() !== this.lifecycleUrl ||
      this.window.webContents.isCrashed() ||
      this.#lifecycle.failed
        ? this.loadLifecycle()
        : this.#lifecycle.load;
    await Promise.all([loading, this.#lifecycle.ready]);
    const contents = this.#workbench?.getVisible() ? this.#workbench.webContents : this.window.webContents;
    contents.focus();
  }

  prepareWorkbench(descriptor: RuntimeDescriptor, runtimeReady: Promise<unknown>) {
    const loading = this.#loadRuntime(descriptor, (signal) =>
      this.#prepareWorkbenchAssets(descriptor, runtimeReady, signal),
    );
    // Keep an early failure owned until showWorkbench joins this preparation.
    void loading.catch(() => {});
    return loading;
  }

  async showWorkbench(descriptor: RuntimeDescriptor) {
    const loading = this.#loadRuntime(descriptor, (signal) => this.#loadWorkbench(descriptor, signal));
    try {
      await loading;
      this.#workbench!.setVisible(true);
      this.syncLifecycleThrottling();
      this.#workbench!.webContents.focus();
    } finally {
      if (this.#workbenchLoad === loading) this.#workbenchLoad = undefined;
    }
  }

  abortWorkbenchStartup(error: Error) {
    if (!this.#workbenchStartup) return false;
    this.#workbenchStartup.abort(error);
    this.#workbench?.webContents.stop();
    return true;
  }

  #startWorkbenchLoad(load: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    this.#workbenchStartup = controller;
    return load(controller.signal)
      .then(() => controller.signal.throwIfAborted())
      .catch((error) => {
        throw controller.signal.aborted ? controller.signal.reason : error;
      })
      .finally(() => {
        if (this.#workbenchStartup === controller) this.#workbenchStartup = undefined;
      });
  }

  #loadRuntime(descriptor: RuntimeDescriptor, load: (signal: AbortSignal) => Promise<void>) {
    if (this.#workbenchRuntimeId !== descriptor.instanceId) {
      const previous = this.#workbenchLoad;
      this.#workbenchRuntimeId = descriptor.instanceId;
      // A failed runtime can expose Retry before its early asset preparation has settled.
      this.#workbenchLoad = previous
        ? previous.catch(() => {}).then(() => this.#startWorkbenchLoad(load))
        : this.#startWorkbenchLoad(load);
    }
    this.#workbenchLoad ??= this.#startWorkbenchLoad(load);
    return this.#workbenchLoad;
  }

  async #loadWorkbench(descriptor: RuntimeDescriptor, signal: AbortSignal) {
    this.#runtimeOrigin = descriptor.origin;
    const [loginUrl] = await Promise.all([
      createRuntimeLoginUrl((input, init) => fetch(input, { ...init, signal }), descriptor),
      waitForStartupReadiness(signal, this.#shown, this.#lifecycle.ready),
    ]);
    signal.throwIfAborted();
    const view = this.#workbench && !this.#workbenchFailed ? this.#workbench : this.createWorkbench();
    await view.webContents.loadURL(loginUrl);
  }

  async #prepareWorkbenchAssets(descriptor: RuntimeDescriptor, runtimeReady: Promise<unknown>, signal: AbortSignal) {
    this.#runtimeOrigin = descriptor.origin;
    // A visible startup document can lack Chromium paint timing on Linux.
    await waitForStartupReadiness(signal, this.#shown, this.#lifecycle.ready);
    signal.throwIfAborted();
    const view = this.#workbench && !this.#workbenchFailed ? this.#workbench : this.createWorkbench();
    // The dashboard waits for this fragment during native bootstrap; it redeems it without reloading.
    await prepareWorkbenchDocument(view.webContents, descriptor, runtimeReady, fetch, signal);
  }

  private loadLifecycle() {
    const previous = this.#lifecycle;
    if (previous.load && !previous.failed && this.window.webContents.isLoadingMainFrame()) return previous.load;
    if (previous.load || previous.failed) {
      previous.close();
      this.#lifecycle = createStartupDocument(this.window.webContents);
    }
    const document = this.#lifecycle;
    document.load = this.window.loadURL(this.lifecycleUrl);
    void document.load.catch(() => {
      document.failed = true;
      document.close();
    });
    return document.load;
  }
}
