import { IconButton } from "@chakra-ui/react";
import { ResourceActionMenu } from "@pstdio/ui";
import type { WorkbenchPanelRenderInput } from "../model";
import { useWorkbenchResourceActionResolver } from "../shell/menus/resource-actions";
import { createWorkbenchResourceMenu } from "../shell/menus/resource-menu";
import { WorkbenchIcon } from "../shell/shared/icon";
import { usePlacementTab } from "../shell/shared/use-placement-tab";
import { useWorkbenchTranslation } from "../use-workbench-translation";

// Previously published resource and placement contributions (including scoped webview actions).
// Preserve the owning placement when running an existing resource command.
export const LegacyViewActions = ({ input }: { input: WorkbenchPanelRenderInput }) => {
  // The menu is built from registries that change without a new reference.
  "use no memo";
  const { workbench, instance } = input;
  const { t } = useWorkbenchTranslation();
  useWorkbenchResourceActionResolver(workbench);
  const snapshot = usePlacementTab(instance, workbench);
  const actions = createWorkbenchResourceMenu(workbench, instance.resource, snapshot, {
    ...instance,
    widgetId: instance.instanceId,
    contributionId: instance.panelId,
  });
  if (!actions.length) return null;
  return (
    <ResourceActionMenu actions={actions}>
      <IconButton data-view-resource-actions="" size="xs" variant="ghost" aria-label={t("moreHeaderActions")}>
        <WorkbenchIcon name="Ellipsis" size={14} />
      </IconButton>
    </ResourceActionMenu>
  );
};
