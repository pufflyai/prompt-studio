import type { ResourceRef, WorkbenchCore, WorkbenchTabSnapshot, WorkbenchWidgetPlacement } from "../../model";
import { resolveResourcePreview } from "../../model/registries/resources/resource-preview";
import { resolveViewResource, viewActions } from "../../renderers/view-actions";
import { placementMenuActions } from "../shared/placement-menu-actions";
import { createMenuItems } from "./command-menu-items";
import { actionsGroup, createWorkbenchResourceActions, toResourceContextAction } from "./resource-actions";

/** What a placement's view offers for itself, such as a new item. Its tab and its page list these after the resource's. */
export const createWorkbenchViewMenu = (workbench: WorkbenchCore, placement: WorkbenchWidgetPlacement | undefined) => {
  const viewId = placement?.viewId;
  if (!viewId) return [];
  const resource = resolveViewResource(workbench, placement.resource);
  return createMenuItems({
    workbench,
    menuPath: [],
    items: viewActions(workbench, { viewId, resource, ownerOnly: true, viewOnly: true }),
    context: {
      resource,
      placement: placement.placementIdentity,
      projectId: workbench.pages.store.getState().projectId,
    },
    onRequestParams: ({ request }) => workbench.commandPalette.requestParams(request),
  }).map((item) => ({ ...toResourceContextAction(item), group: actionsGroup }));
};

export const createWorkbenchResourceMenu = (
  workbench: WorkbenchCore,
  subject: ResourceRef | undefined,
  snapshot: WorkbenchTabSnapshot,
  placement?: WorkbenchWidgetPlacement,
) => {
  const resource = subject
    ? resolveResourcePreview(subject, workbench.resources.preview.store.getState().changes)
    : undefined;
  return [
    ...(resource
      ? createWorkbenchResourceActions(workbench, resource, {
          context: {
            placement: placement?.placementIdentity,
            projectId: workbench.pages.store.getState().projectId,
          },
        })
      : []),
    ...placementMenuActions(workbench, snapshot, resource, placement),
  ];
};
