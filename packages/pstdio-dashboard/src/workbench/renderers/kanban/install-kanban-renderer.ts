import { LoadingState } from "@pstdio/ui";
import { createElement, Suspense } from "react";
import { getWorkbenchRenderers, type WorkbenchCore } from "../../model";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-params-dialog";

import { loadCollectionView } from "./load-collection-view";

const WorkbenchKanbanView = loadCollectionView(async () => (await import("./kanban-view")).WorkbenchKanbanView);
const WorkbenchResourceListView = loadCollectionView(
  async () => (await import("../resource-list/install-resource-list-renderer")).renderWorkbenchResourceList,
);

// Track per-core installation so repeated <Workbench> renders are idempotent.
const installed = new WeakSet<WorkbenchCore>();

export const installWorkbenchKanbanRenderer = (
  workbench: WorkbenchCore,
  options: { renderParamField?: CommandParamFieldRenderer } = {},
) => {
  if (installed.has(workbench)) return;
  installed.add(workbench);
  getWorkbenchRenderers(workbench).setKanbanRendererImplementation(
    ({ workbench: scope, instance, kanbanRendererId, visible }) => {
      const contribution = getWorkbenchRenderers(scope).getKanbanRenderer(kanbanRendererId);
      if (!contribution) return null;
      const props = {
        workbench: scope,
        contribution,
        placement: instance,
        visible,
        renderParamField: options.renderParamField,
      };
      return createElement(
        Suspense,
        { fallback: createElement(LoadingState) },
        createElement(
          contribution.presentation === "resourceList" ? WorkbenchResourceListView : WorkbenchKanbanView,
          props,
        ),
      );
    },
  );
};
