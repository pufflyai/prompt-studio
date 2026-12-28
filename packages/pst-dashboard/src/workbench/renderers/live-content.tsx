import { Button, IconButton } from "@chakra-ui/react";
import { resourceKey } from "@pstdio/sdk/extensions";
import { ActionLayout, Tooltip } from "@pstdio/ui";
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
      const button = {
        size: "xs",
        variant: "ghost",
        "aria-label": item.label,
        "aria-pressed": item.isSelected,
        disabled: item.isDisabled || !row.action,
        onClick: item.onClick,
      } as const;
      // The header of a popover is narrow, so an icon stands for its action there.
      if (input.statusBar && item.icon)
        return (
          <Tooltip key={JSON.stringify([group.id, row.id])} content={item.label}>
            <IconButton {...button}>{item.icon}</IconButton>
          </Tooltip>
        );
      return (
        <Button key={JSON.stringify([group.id, row.id])} {...button} title={group.label}>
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
