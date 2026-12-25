import { IconButton } from "@chakra-ui/react";
import { ResourceActionMenu } from "@pstdio/ui";
import type { WorkbenchCore } from "../model";
import { resolveResourcePreview } from "../model/registries/resources/resource-preview";
import { useBreadcrumbPlacement } from "../shell/breadcrumb/use-breadcrumb-placement";
import { createWorkbenchLocationActions, useWorkbenchResourceActionResolver } from "../shell/menus/resource-actions";
import { createWorkbenchResourceMenu } from "../shell/menus/resource-menu";
import { usePanelPositionActions } from "../shell/region/panel-position-controls";
import { WorkbenchIcon } from "../shell/shared/icon";
import { placementMenuActions } from "../shell/shared/placement-menu-actions";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";
import { useWorkbenchTranslation } from "../use-workbench-translation";
export const PageLocation = (props: { workbench: WorkbenchCore }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench } = props;
  const items = useWorkbenchStore(workbench.breadcrumbs.store, (state) => state.items) ?? [];
  const changes = useWorkbenchStore(workbench.resources.preview.store, (state) => state.changes);
  useWorkbenchResourceActionResolver(workbench);
  const { placement, snapshot, resourcePresentation } = useBreadcrumbPlacement(workbench);
  const subject = placement?.resource ?? items.at(-1)?.resource;
  const resource = subject ? resolveResourcePreview(subject, changes) : undefined;
  const moveActions = usePanelPositionActions(workbench, "main");
  const actions = [
    ...moveActions,
    ...createWorkbenchResourceMenu(workbench, resource, snapshot, placement),
    ...placementMenuActions(workbench, { menu: items.at(-1)?.menu }, resource, placement),
    ...createWorkbenchLocationActions(workbench, resource).map((action) => ({
      ...action,
      group: { id: "location", label: translate("location") },
    })),
  ];
  if (items.length === 0 || actions.length === 0) return null;
  const resourceLabel = resourcePresentation.label ?? resource?.label ?? resource?.id ?? resource?.type;
  const label = resource ? translate("actionsFor", { name: resourceLabel }) : translate("pageActions");
  return (
    <ResourceActionMenu actions={actions} positioning={{ placement: "bottom-start" }}>
      <IconButton size="xs" variant="ghost" aria-label={label} data-view-location="">
        <WorkbenchIcon name="ChevronDown" size={14} />
      </IconButton>
    </ResourceActionMenu>
  );
};
