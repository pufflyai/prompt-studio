import { Button } from "@chakra-ui/react";
import { resourceKey } from "@pstdio/sdk/extensions";
import { ActionLayout } from "@pstdio/ui";
import type { WorkbenchPanelInstance, WorkbenchPanelRenderInput } from "../model";
import { placementRowAction } from "../shell/shared/placement-menu-actions";
import { usePlacementTab } from "../shell/shared/use-placement-tab";
import { useWorkbenchReadNotice } from "./use-workbench-read-notice";

interface LiveControlsProps {
  input: WorkbenchPanelRenderInput;
  viewId: string;
  placement: WorkbenchPanelInstance;
}

const LiveControls = ({ input, viewId, placement }: LiveControlsProps) => {
  const { workbench, visible } = input;
  const { placementIdentity, resource } = placement;
  const snapshot = usePlacementTab(placement, workbench);
  useWorkbenchReadNotice(workbench, "page controls", {
    visible: visible !== false,
    scope: JSON.stringify([viewId, placementIdentity, resourceKey(resource)]),
    failed: snapshot.loadState === "failed",
    waiting: snapshot.loadState === "pending",
  });
  const context = { placement: placementIdentity, projectId: workbench.pages.store.getState().projectId };
  const invocation = workbench.viewers.captureContext(placementIdentity);
  return snapshot.content?.map((group) =>
    group.rows.map((row) => {
      const item = placementRowAction(workbench, row, resource, context, invocation);
      return (
        <Button
          key={JSON.stringify([group.id, row.id])}
          size="xs"
          variant="ghost"
          aria-label={item.label}
          title={group.label}
          aria-pressed={item.isSelected}
          disabled={item.isDisabled || !row.action}
          onClick={item.onClick}
        >
          <ActionLayout layout={item.actionLayout} icon={item.icon} label={item.label} />
        </Button>
      );
    }),
  );
};

/** Controls returned by the query of the view's Live element. */
export const LiveContent = ({ input, viewId }: Omit<LiveControlsProps, "placement">) => {
  const live = input.workbench.views.getView(viewId)?.content?.live;
  return live ? <LiveControls input={input} viewId={viewId} placement={{ ...input.instance, tab: live }} /> : null;
};
