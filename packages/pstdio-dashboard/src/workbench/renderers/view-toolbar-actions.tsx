import { Button, HStack, Separator } from "@chakra-ui/react";
import { ActionErrorSlot, AlertMessage } from "@pstdio/ui";
import { Fragment, type ReactNode, useContext, useState } from "react";
import type { WorkbenchCommandExecutionContext, WorkbenchCore } from "../model";
import type { ViewToolbarAction } from "../model/registries/renderers/view-toolbar-action";
import type { CommandParamFieldRenderer } from "../shell/command-palette/command-params-dialog";
import { SettingsHeaderContent, SettingsPageContext } from "../shell/settings/settings-page-context";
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
  // Keep actions reachable when the search field expands in the narrow settings viewport.
  const settingsPage = useContext(SettingsPageContext);
  const Placement = settingsPage ? SettingsHeaderContent : Fragment;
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
    <Placement>
      <HStack gap="xs" position="relative" flexWrap={settingsPage ? "wrap" : undefined}>
        {!settingsPage && items.length > 0 ? <Separator orientation="vertical" height="{spacing.lg}" /> : null}
        {items.map((item) => (
          <Button
            key={item.id}
            size="xs"
            variant={
              actions?.find((action) => action.id === item.id)?.presentation === "primary" ? "primary" : "outline"
            }
            disabled={item.disabled}
            onClick={() => {
              setError(undefined);
              item.onAction?.();
            }}
          >
            {item.icon as ReactNode}
            {item.label}
          </Button>
        ))}
        {error ? (
          <ActionErrorSlot edge="below">
            <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
          </ActionErrorSlot>
        ) : null}
      </HStack>
      <TreeParamsDialog
        workbench={workbench}
        request={request}
        renderParamField={renderParamField}
        onClose={() => setRequest(null)}
      />
    </Placement>
  );
};
