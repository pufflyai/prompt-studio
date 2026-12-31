import type { RuntimeDescriptor } from "pstdio/runtime";
import type { DesktopProjectTabsState, DesktopStartupAppearance, DesktopWindowLaunch } from "../desktop-api";
import { isProjectTabsState } from "./desktop-project-tabs-store";
import type { DesktopWindowController, WorkbenchLoadFailure } from "./window-controller";

const parseWindowLaunch = (value: unknown): DesktopWindowLaunch => {
  if (!value || typeof value !== "object" || !("projectId" in value)) throw new Error("A project is required");
  const { projectId } = value;
  const tab = "tab" in value ? value.tab : undefined;
  const projectState = "projectState" in value ? value.projectState : undefined;
  if (typeof projectId !== "string" || !projectId.trim() || projectId.length > 256) {
    throw new Error("Invalid project ID");
  }
  if (tab !== undefined && (typeof tab !== "string" || tab.length > 64 * 1024)) {
    throw new Error("Invalid workbench tab");
  }
  if (projectState === undefined) return { projectId, tab };
  if (
    !projectState ||
    typeof projectState !== "object" ||
    Array.isArray(projectState) ||
    Object.values(projectState).some((item) => typeof item !== "string") ||
    tab !== undefined
  ) {
    throw new Error("Invalid project window state");
  }
  return { projectId, projectState: projectState as Record<string, string> };
};

interface AdditionalWindowState {
  launch: DesktopWindowLaunch;
  tabs: DesktopProjectTabsState;
  ready?: ReturnType<typeof Promise.withResolvers<void>>;
}

interface WindowLifecycle {
  promote: (controller: DesktopWindowController) => void;
  allowQuit: () => boolean;
  requestQuit: () => void;
  recover: (failure: WorkbenchLoadFailure) => void;
}

export class DesktopAdditionalWindows {
  #original?: DesktopWindowController;
  #lifecycle?: WindowLifecycle;

  attach(controller: DesktopWindowController, lifecycle: WindowLifecycle) {
    this.#original = controller;
    this.#lifecycle = lifecycle;
    this.#watch(controller);
  }

  #watch(controller: DesktopWindowController) {
    controller.window.on("close", (event) => {
      if (this.#lifecycle?.allowQuit() || this.list().length > 1) return;
      event.preventDefault();
      this.#lifecycle?.requestQuit();
    });
    controller.window.once("closed", () => {
      const wasPrimary = controller === this.primary();
      if (controller === this.#original) this.#original = undefined;
      this.#windows.delete(controller);
      const next = this.primary();
      if (wasPrimary && next) this.#lifecycle?.promote(next);
    });
  }

  // Keep the surviving window's own launch and tabs, even when it takes over app-wide dialogs.
  primary = () =>
    this.#original ?? this.list().find((item) => !this.#windows.get(item)?.launch.tab) ?? this.list()[0] ?? null;

  readonly #windows = new Map<DesktopWindowController, AdditionalWindowState>();

  list() {
    return this.#original ? [this.#original, ...this.#windows.keys()] : [...this.#windows.keys()];
  }

  forProject(projectId: string, openProject: (source: DesktopWindowController, localProjectId: string) => void) {
    for (const [controller, state] of this.#windows) {
      if (!state.launch.tab && state.tabs.projectIds.includes(projectId)) return controller;
    }
    // A detached tab cannot consume OS links. Reopen its known local project and
    // let the new primary validate the pending resource once its workbench loads.
    const source = this.primary();
    if (!source) return;
    const launch = this.#windows.get(source)?.launch;
    if (launch?.tab) openProject(source, launch.projectId);
  }

  getTabs(controller: DesktopWindowController) {
    return this.#windows.get(controller)?.tabs;
  }

  setTabs(controller: DesktopWindowController, value: unknown) {
    const state = this.#windows.get(controller);
    if (!state) return false;
    if (!isProjectTabsState(value)) throw new Error("Invalid project tabs");
    state.tabs = value;
    return true;
  }

  takeLaunch(controller: DesktopWindowController) {
    const state = this.#windows.get(controller);
    if (!state) return null;
    const launch = state.launch;
    state.launch = { projectId: launch.projectId, tab: launch.tab };
    return launch;
  }

  confirmProjectWindow(controller: DesktopWindowController) {
    this.#windows.get(controller)?.ready?.resolve();
  }

  async open(
    source: DesktopWindowController,
    descriptor: RuntimeDescriptor,
    appearance: DesktopStartupAppearance | undefined,
    value: unknown,
  ) {
    const launch = parseWindowLaunch(value);
    const controller = source.createAdditional(appearance, (failure) => {
      if (controller === this.primary()) this.#lifecycle?.recover(failure);
      else controller.window.close();
    });
    const { window } = controller;
    const ready = launch.projectState ? Promise.withResolvers<void>() : undefined;
    this.#windows.set(controller, { launch, tabs: { projectIds: [launch.projectId] }, ready });
    this.#watch(controller);
    const timer = ready && setTimeout(() => ready.reject(new Error("The project window could not open")), 30_000);
    window.once("closed", () => {
      ready?.reject(new Error("The project window closed"));
    });
    try {
      await Promise.all([controller.showLifecycle(), controller.showWorkbench(descriptor), ready?.promise]);
    } catch (error) {
      if (!window.isDestroyed()) {
        if (controller === this.primary()) this.#lifecycle?.recover({ reason: "navigation_failed" });
        else window.destroy();
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  notifyUpdate() {
    for (const controller of this.list()) controller.notifyUpdate();
  }

  closeAllExceptPrimary() {
    const owner = this.primary();
    for (const controller of this.list()) if (controller !== owner) controller.window.close();
  }
}
