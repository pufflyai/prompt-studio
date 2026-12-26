import { LoadingState } from "@pstdio/ui";
import { createElement, Suspense } from "react";
import { getWorkbenchRenderers, type WorkbenchCore } from "../../model";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-param-field";
import { createLazyPanel } from "../lazy-panel";

const WorkbenchControlsView = createLazyPanel(async () => ({
  default: (await import("./controls-view")).WorkbenchControlsView,
}));

// Track per-core installation so repeated <Workbench> renders are idempotent.
const installed = new WeakSet<WorkbenchCore>();

export const installWorkbenchControlsRenderer = (
  workbench: WorkbenchCore,
  options: { renderParamField?: CommandParamFieldRenderer } = {},
) => {
  if (installed.has(workbench)) return;
  installed.add(workbench);
  getWorkbenchRenderers(workbench).setControlsRendererImplementation(
    ({ workbench: scope, instance, controlsRendererId, visible }) => {
      const contribution = getWorkbenchRenderers(scope).getControlsRenderer(controlsRendererId);
      if (!contribution) return null;
      return createElement(
        Suspense,
        { fallback: createElement(LoadingState) },
        createElement(WorkbenchControlsView, {
          workbench: scope,
          contribution,
          placement: instance,
          visible,
          renderParamField: options.renderParamField,
        }),
      );
    },
  );
};
