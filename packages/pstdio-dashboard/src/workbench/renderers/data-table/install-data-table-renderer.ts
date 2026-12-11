import { createElement } from "react";
import { getWorkbenchRenderers, type WorkbenchCore } from "../../model";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-params-dialog";
import { WorkbenchDataTableView } from "./lazy-data-table-view";

const installed = new WeakSet<WorkbenchCore>();

export const installWorkbenchDataTableRenderer = (
  workbench: WorkbenchCore,
  options: { renderParamField?: CommandParamFieldRenderer } = {},
) => {
  if (installed.has(workbench)) return;
  installed.add(workbench);
  getWorkbenchRenderers(workbench).setDataTableRendererImplementation(
    ({ workbench: scope, instance, dataTableRendererId, visible }) => {
      const contribution = getWorkbenchRenderers(scope).getDataTableRenderer(dataTableRendererId);
      if (!contribution) return null;
      return createElement(WorkbenchDataTableView, {
        workbench: scope,
        contribution,
        placement: instance,
        visible,
        renderParamField: options.renderParamField,
      });
    },
  );
};
