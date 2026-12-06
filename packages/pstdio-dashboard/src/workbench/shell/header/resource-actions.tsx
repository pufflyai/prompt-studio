import { ResourceActionMenu } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import type { WorkbenchCore } from "../../model";
import { resolveResourcePreview } from "../../model/registries/resources/resource-preview";
import { useBreadcrumbPlacement } from "../breadcrumb/use-breadcrumb-placement";
import { createWorkbenchLocationActions, useWorkbenchResourceActionResolver } from "../menus/resource-actions";
import { createWorkbenchResourceMenu } from "../menus/resource-menu";
import { usePanelPositionActions } from "../region/panel-position-controls";
import { WorkbenchIcon } from "../shared/icon";
import { placementMenuActions } from "../shared/placement-menu-actions";
import { useWorkbenchStore } from "../shared/use-workbench-store";
export const WorkbenchBreadcrumbActions = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const items = useWorkbenchStore(workbench.breadcrumbs.store, (state) => state.items) ?? [];
  const changes = useWorkbenchStore(workbench.resources.preview.store, (state) => state.changes);
  const { placement, snapshot, resourcePresentation } = useBreadcrumbPlacement(workbench);
  useWorkbenchResourceActionResolver(workbench);
  const subject = placement?.resource ?? items.at(-1)?.resource;
  const resource = subject ? resolveResourcePreview(subject, changes) : undefined;
  const resourceActions = createWorkbenchResourceMenu(workbench, resource, snapshot, placement);
  const moveActions = usePanelPositionActions(workbench, "main");
  const actions = [
    ...moveActions,
    ...resourceActions,
    ...placementMenuActions(workbench, { menu: items.at(-1)?.menu }, resource, placement),
    ...createWorkbenchLocationActions(workbench, resource).map((action) => ({
      ...action,
      group: { id: "location", label: "Location" },
    })),
  ];
  if (items.length === 0 || actions.length === 0) return null;
  const resourceLabel = resourcePresentation.label ?? resource?.label ?? resource?.id ?? resource?.type;
  const label = resource ? `Actions for ${resourceLabel}` : "Page actions";
  return (
    <ResourceActionMenu actions={actions} positioning={{ placement: "bottom-start" }}>
      <Button
        className="workbench-header-icon"
        data-variant="ghost"
        aria-label={label}
        data-workbench-breadcrumb-resource-actions=""
      >
        <WorkbenchIcon name="ChevronDown" size={14} />
      </Button>
    </ResourceActionMenu>
  );
};
