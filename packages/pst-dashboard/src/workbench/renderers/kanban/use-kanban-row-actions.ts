import type { ResourceContextAction } from "@pstdio/ui";
import { useContext } from "react";
import type { KanbanRendererRow, ResourceRef, WorkbenchCore, WorkbenchPanelInstance } from "../../model";
import { runUserAction } from "../../model/shared/run-user-action";
import { boundedResource, setWorkbenchSelection } from "../../model/workbench-context";
import { useWorkbenchResourceActionResolver } from "../../shell/menus/resource-actions";
import { DismissResourceMenu } from "../resource-list/dismiss-resource-menu";
import type { ReactRegisteredKanbanRendererContribution } from "./kanban-presentation";
export const isKanbanRowResource = (resource: unknown): resource is ResourceRef =>
  Boolean(
    resource &&
      typeof resource === "object" &&
      "type" in resource &&
      typeof resource.type === "string" &&
      "id" in resource &&
      typeof resource.id === "string",
  );

export const mergeKanbanViewRowActions = (
  resourceActions: ResourceContextAction[],
  contributionActions: ResourceContextAction[],
) => {
  const resourceActionKeys = new Set(resourceActions.map((action) => action.key));
  const resourceCommandIds = new Set(resourceActions.flatMap((action) => (action.commandId ? [action.commandId] : [])));
  return [
    ...resourceActions,
    ...contributionActions.filter(
      (action) =>
        !resourceActionKeys.has(action.key) && (!action.commandId || !resourceCommandIds.has(action.commandId)),
    ),
  ];
};

export const useKanbanRowActions = (
  workbench: WorkbenchCore,
  placement: WorkbenchPanelInstance,
  contribution: ReactRegisteredKanbanRendererContribution,
  openActionLabel: string,
) => {
  const dismiss = useContext(DismissResourceMenu);
  const resolveResourceActions = useWorkbenchResourceActionResolver(workbench);
  const handleOpenRow = (row: KanbanRendererRow) => {
    const projectId = workbench.pages.store.getState().projectId;
    const selected = projectId && isKanbanRowResource(row.resource) && boundedResource(row.resource, projectId);
    setWorkbenchSelection(
      workbench,
      placement.instanceId,
      selected ? { kind: "resources", items: [selected] } : { kind: "none" },
    );
    if (row.target || contribution.onRowActivate) dismiss?.();
    if (row.target) {
      void runUserAction(workbench, openActionLabel, () => workbench.navigation.openTarget(row.target!));
      return;
    }
    if (contribution.onRowActivate)
      void runUserAction(workbench, openActionLabel, () => contribution.onRowActivate!(row));
  };

  const getRowContextMenuActions = (row: KanbanRendererRow) => {
    const resourceActions = isKanbanRowResource(row.resource) ? resolveResourceActions(row.resource) : [];
    const contributionActions = (contribution.getRowContextMenuActions?.(row) ?? []).map((action) => ({
      ...action,
      onClick: () => runUserAction(workbench, action.label, () => action.onClick?.()),
    }));
    return mergeKanbanViewRowActions(resourceActions, contributionActions);
  };
  return { handleOpenRow, getRowContextMenuActions };
};
