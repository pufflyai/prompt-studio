import { Button, HStack, IconButton, Separator } from "@chakra-ui/react";
import { ActionErrorSlot, AlertMessage, ResourceActionMenu } from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import type { WorkbenchCommandExecutionContext, WorkbenchCore } from "../model";
import type { ViewToolbarAction } from "../model/registries/renderers/view-toolbar-action";
import type { CommandParamFieldRenderer } from "../shell/command-palette/command-params-dialog";
import { WorkbenchIcon } from "../shell/shared/icon";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";
import { createTreeContextMenuItems, type TreeActionParamsRequest } from "./tree/tree-actions";
import { TreeParamsDialog } from "./tree/tree-params-dialog";

interface ViewToolbarActionsProps {
  workbench: WorkbenchCore;
  actions?: ViewToolbarAction[];
  settings?: { menuLabel: string; disabled: boolean };
  context?: WorkbenchCommandExecutionContext;
  renderParamField?: CommandParamFieldRenderer;
}

const settingsActions = (actions: ViewToolbarAction[] | undefined, settings: ViewToolbarActionsProps["settings"]) =>
  settings ? actions?.filter((action) => action.presentation === "secondary").map((action) => action.id) : undefined;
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
  const invoke = (item: (typeof items)[number]) => {
    if (props.settings?.disabled || item.disabled) return;
    setError(undefined);
    item.onAction?.();
  };
  const alert = error ? (
    <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
  ) : null;
  const secondary = new Set(settingsActions(actions, props.settings));
  const menu = items
    .filter((item) => secondary.has(item.id))
    .map((item) => ({
      key: item.id,
      label: item.label,
      onClick: () => invoke(item),
      isDisabled: props.settings?.disabled || item.disabled,
      icon: item.icon as ReactNode,
    }));
  return (
    <>
      <HStack gap="xs" position="relative" wrap={props.settings ? "wrap" : undefined}>
        {!props.settings && items.length > 0 ? <Separator orientation="vertical" height="{spacing.lg}" /> : null}
        {items
          .filter((item) => !secondary.has(item.id))
          .map((item) => (
            <Button
              key={item.id}
              size="xs"
              variant={
                actions?.find((action) => action.id === item.id)?.presentation === "primary" ? "primary" : "outline"
              }
              disabled={props.settings?.disabled || item.disabled}
              onClick={() => invoke(item)}
            >
              {item.icon as ReactNode}
              {item.label}
            </Button>
          ))}
        {props.settings && menu.length > 0 && (
          <ResourceActionMenu actions={menu}>
            <IconButton
              aria-label={props.settings.menuLabel}
              size="xs"
              variant="outline"
              disabled={props.settings.disabled}
            >
              <WorkbenchIcon name="Ellipsis" size={14} />
            </IconButton>
          </ResourceActionMenu>
        )}
        {alert && !props.settings ? <ActionErrorSlot edge="below">{alert}</ActionErrorSlot> : null}
      </HStack>
      {props.settings ? alert : null}
      <TreeParamsDialog
        workbench={workbench}
        request={request}
        renderParamField={renderParamField}
        onClose={() => setRequest(null)}
      />
    </>
  );
};
