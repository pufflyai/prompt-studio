import { ActionErrorSlot, AlertMessage } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Separator as SdkSeparator } from "@ui-sdk/react/separator";
import { type ReactNode, useState } from "react";
import type { WorkbenchCommandExecutionContext, WorkbenchCore } from "../model";
import type { ViewToolbarAction } from "../model/registries/renderers/view-toolbar-action";
import type { CommandParamFieldRenderer } from "../shell/command-palette/command-params-dialog";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";
import { createTreeContextMenuItems, type TreeActionParamsRequest } from "./tree/tree-actions";
import { TreeParamsDialog } from "./tree/tree-params-dialog";

interface ViewToolbarActionsProps {
  workbench: WorkbenchCore;
  actions?: ViewToolbarAction[];
  context?: WorkbenchCommandExecutionContext;
  renderParamField?: CommandParamFieldRenderer;
}

export const ViewToolbarActions = (props: ViewToolbarActionsProps) => {
  const { workbench, actions, context, renderParamField } = props;
  const [request, setRequest] = useState<TreeActionParamsRequest | null>(null);
  const [error, setError] = useState<string>();
  useWorkbenchStore(workbench.context.store, (state) => state.values);
  useWorkbenchStore(workbench.commands.store, (state) => state.commands);
  const items = createTreeContextMenuItems({
    workbench,
    actions,
    context,
    onRequestParams: setRequest,
    onCommandError: (error) => setError(error instanceof Error ? error.message : String(error)),
  });
  return (
    <>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", position: "relative" }}>
        {items.length > 0 ? (
          <SdkSeparator orientation="vertical" style={{ height: "var(--pstdio-space-2xl)" }} />
        ) : null}
        {items.map((item) => (
          <SdkButton
            key={item.id}
            disabled={item.disabled}
            onClick={() => {
              setError(undefined);
              item.onAction?.();
            }}
            data-size="xs"
            data-variant={
              actions?.find((action) => action.id === item.id)?.presentation === "primary" ? "solid" : "outline"
            }
          >
            {item.icon as ReactNode}
            {item.label}
          </SdkButton>
        ))}
        {error ? (
          <ActionErrorSlot edge="below">
            <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
          </ActionErrorSlot>
        ) : null}
      </div>
      <TreeParamsDialog
        workbench={workbench}
        request={request}
        renderParamField={renderParamField}
        onClose={() => setRequest(null)}
      />
    </>
  );
};
