import type { RuntimeDescriptor } from "pstdio/runtime";
import type { DesktopProjectTabsState, DesktopStartupAppearance, DesktopWindowLaunch } from "../desktop-api";
import { isProjectTabsState } from "./desktop-project-tabs-store";
import type { DesktopWindowController } from "./window-controller";

const parseWindowLaunch = (value: unknown): DesktopWindowLaunch => {
  if (!value || typeof value !== "object" || !("projectId" in value)) throw new Error("A project is required");
  const { projectId } = value;
  const tab = "tab" in value ? value.tab : undefined;
  if (typeof projectId !== "string" || !projectId.trim() || projectId.length > 256) {
    throw new Error("Invalid project ID");
  }
  if (tab !== undefined && (typeof tab !== "string" || tab.length > 64 * 1024)) {
    throw new Error("Invalid workbench tab");
  }
  return { projectId, tab };
};

interface AdditionalWindowState {
  launch: DesktopWindowLaunch;
  tabs: DesktopProjectTabsState;
}

export class DesktopAdditionalWindows {
  readonly #windows = new Map<DesktopWindowController, AdditionalWindowState>();

  list() {
    return [...this.#windows.keys()];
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
    state.launch = { projectId: launch.projectId };
    return launch;
  }

  async open(
    source: DesktopWindowController,
    descriptor: RuntimeDescriptor,
    appearance: DesktopStartupAppearance | undefined,
    value: unknown,
  ) {
    const launch = parseWindowLaunch(value);
    const controller = source.createAdditional(appearance, () => controller.window.close());
    const { window } = controller;
    this.#windows.set(controller, { launch, tabs: { projectIds: [launch.projectId] } });
    window.once("closed", () => this.#windows.delete(controller));
    try {
      await Promise.all([controller.showLifecycle(), controller.showWorkbench(descriptor)]);
    } catch (error) {
      if (!window.isDestroyed()) window.destroy();
      throw error;
    }
  }

  closeAll() {
    for (const { window } of this.list()) window.close();
  }
}
