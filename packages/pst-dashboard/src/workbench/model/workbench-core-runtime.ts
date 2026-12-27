import { type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import { defaultPageResourceCodec } from "pst-api-contracts";
import { workbenchText } from "@/workbench/model/shared/localization";
import { registerArrangementCommands } from "./controllers/composition/arrangement-commands";
import { connectMainFullscreen } from "./controllers/fullscreen/main-fullscreen";
import { registerKeyboardCommands } from "./controllers/keyboard/keyboard-registration";
import { connectWorkbenchPageBreadcrumbs } from "./controllers/page-location/page-breadcrumbs";
import { inAppMode } from "./controllers/page-location/page-location-modes";
import type { createCoreLayoutCache } from "./controllers/page-runtime/workbench-layout-cache-input";
import { connectModeLayoutCache } from "./controllers/page-runtime/workbench-layout-context";
import { registerSidePanelPreferences } from "./controllers/side-panel/side-panel-preferences";
import { workbenchCommandPaletteMenuPath } from "./registries/menus/workbench-menu-paths";
import { runWorkbenchEffect } from "./shared/workbench-effect";
import { connectWorkbenchCoreState } from "./workbench-core-connections";
import type { createCoreRenderers } from "./workbench-core-renderers";
import type { createWorkbenchInput, WorkbenchCore } from "./workbench-core-types";
import { setWorkbenchRenderers } from "./workbench-renderers";
export const connectWorkbenchRuntime = (
  core: WorkbenchCore,
  input: createWorkbenchInput,
  renderers: ReturnType<typeof createCoreRenderers>,
  layoutCache: ReturnType<typeof createCoreLayoutCache>,
) => {
  setWorkbenchRenderers(core, renderers);
  const disposeFullscreen = connectMainFullscreen(core);
  registerArrangementCommands(core);
  const bubblePreferences = registerSidePanelPreferences(core.preferences);
  const disposeKeyboard = registerKeyboardCommands(core);
  core.commands.registerCommand(
    {
      id: "workbench.page.openDefault",
      get label() {
        return workbenchText("openDefaultPage");
      },
      category: "Navigation",
    },
    {
      execute: () => core.pageLocations.navigateToDefaultPage(),
      isEnabled: () => Boolean(core.pages.store.getState().projectId),
      isVisible: () => Boolean(core.pages.store.getState().projectId),
    },
  );
  core.layout.registerMenuItem(workbenchCommandPaletteMenuPath, { commandId: "workbench.page.openDefault" });
  const canLeaveMode = () => inAppMode(core.pages.store.getState());
  core.commands.registerCommand(
    {
      id: "workbench.mode.leave",
      get label() {
        return workbenchText("leaveMode");
      },
      category: "Navigation",
    },
    {
      execute: () => core.pageLocations.navigateToPreviousMode(),
      isEnabled: canLeaveMode,
      isVisible: canLeaveMode,
    },
  );
  core.layout.registerMenuItem(workbenchCommandPaletteMenuPath, { commandId: "workbench.mode.leave" });
  const layout = connectModeLayoutCache(core, layoutCache);
  const breadcrumbSources = {
    breadcrumbs: core.breadcrumbs,
    locations: core.pageLocations,
    pages: core.pages,
    navigationTrees: core.navigationTrees,
    modes: core.modes,
  };
  const breadcrumbs = connectWorkbenchPageBreadcrumbs({
    ...breadcrumbSources,
    layout: core.layout,
    resources: input.pageResources ?? defaultPageResourceCodec,
  });
  const state = connectWorkbenchCoreState(core, input);

  return () => {
    for (const release of [
      () => state.dispose(),
      () => breadcrumbs.dispose(),
      () => layout.dispose(),
      disposeKeyboard,
      () => bubblePreferences.dispose(),
      disposeFullscreen,
    ])
      runWorkbenchEffect("runtime connection disposal", release);
  };
};

export const listOpenResources = (core: WorkbenchCore, resources: ResourceRef[]) => {
  const resource = core.pages.getContent()?.resource;
  return resource
    ? [...resources.filter((entry) => resourceKey(entry) !== resourceKey(resource)), resource]
    : resources;
};
