import { Box, Button, HStack, IconButton, Separator } from "@chakra-ui/react";
import { ActionErrorSlot, AlertMessage, ResourceActionMenu, SettingsGroup } from "@pstdio/ui";
import { type ReactNode, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { WorkbenchCommandExecutionContext, WorkbenchCore } from "../model";
import type { ViewToolbarAction } from "../model/registries/renderers/view-toolbar-action";
import type { CommandParamFieldRenderer } from "../shell/command-palette/command-params-dialog";
import { settingsLeaveGuard } from "../shell/settings/settings-leave-guard";
import { WorkbenchIcon } from "../shell/shared/icon";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";
import { createTreeContextMenuItems, type TreeActionParamsRequest } from "./tree/tree-actions";
import { TreeParamsDialog } from "./tree/tree-params-dialog";

interface ViewToolbarActionsProps {
  workbench: WorkbenchCore;
  actions?: ViewToolbarAction[];
  settings?: { menuLabel: string; disabled: boolean; group?: boolean; inline?: { title: string; id: string } };
  context?: WorkbenchCommandExecutionContext;
  renderParamField?: CommandParamFieldRenderer;
}

// Deferred menu callbacks resolve by ID. Never dispatch an ambiguous declaration.
export const uniqueToolbarActions = (actions?: ViewToolbarAction[]) => {
  if (!actions) return;
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const action of actions) {
    if (seen.has(action.id)) duplicates.add(action.id);
    seen.add(action.id);
  }
  return duplicates.size ? actions.filter((action) => !duplicates.has(action.id)) : actions;
};
const settingsActions = (actions: ViewToolbarAction[] | undefined, settings: ViewToolbarActionsProps["settings"]) =>
  settings ? actions?.filter((action) => action.presentation === "secondary").map((action) => action.id) : undefined;
export const ViewToolbarActions = (props: ViewToolbarActionsProps) => {
  const { workbench, context, renderParamField } = props;
  const actions = uniqueToolbarActions(props.actions);
  const guard = settingsLeaveGuard(workbench);
  const savingOrDirty = useSyncExternalStore(guard.subscribe, () => {
    const draft = guard.getActions();
    return Boolean(props.settings && (draft?.dirty || draft?.saving));
  });
  const inline = props.settings?.inline;
  const locked = Boolean(props.settings?.disabled || savingOrDirty);
  const [request, setRequest] = useState<TreeActionParamsRequest | null>(null);
  const [error, setError] = useState<string>();
  useWorkbenchStore(workbench.context.store, (state) => state.values);
  useWorkbenchStore(workbench.commands.store, (state) => state.commands);
  const items = createTreeContextMenuItems({
    workbench,
    actions,
    context,
    settings: Boolean(props.settings),
    onRequestParams: setRequest,
    onCommandError: (error) => setError(error instanceof Error ? error.message : String(error)),
  });
  // The menu defers ordinary actions until the closing animation finishes. Recheck
  // the current actions in case a refresh locked the form or removed the item.
  const available = useRef<typeof items>([]);
  useLayoutEffect(() => {
    if (locked && !inline) setRequest(null);
    available.current = locked ? [] : items;
    return () => {
      available.current = [];
    };
  }, [items, locked, inline]);
  const invoke = (id: string) => {
    const item = available.current.find((action) => action.id === id);
    if (!item || item.disabled) return;
    setError(undefined);
    item.onAction?.();
  };
  const alert = error ? (
    <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
  ) : null;
  const edit = items.find((item) => item.id === inline?.id);
  const secondary = new Set(settingsActions(actions, props.settings));
  const menu = items
    .filter((item) => secondary.has(item.id))
    .map((item) => ({
      key: item.id,
      label: item.label,
      // Clipboard writes need the selecting gesture, before the menu closes.
      onSelect: item.runOnSelect ? () => invoke(item.id) : undefined,
      onClick: item.runOnSelect ? undefined : () => invoke(item.id),
      isDisabled: locked || item.disabled,
      icon: item.icon as ReactNode,
    }));
  const toolbar = (
    <>
      <HStack gap="xs" position="relative" wrap={props.settings ? "wrap" : undefined}>
        {!props.settings && items.length > 0 ? <Separator orientation="vertical" height="{spacing.lg}" /> : null}
        {items
          .filter((item) => !secondary.has(item.id) && item !== edit)
          .map((item) =>
            props.settings?.group && item.icon && actions?.find((action) => action.id === item.id)?.icon ? (
              <IconButton
                key={item.id}
                aria-label={item.label}
                title={item.label}
                size="xs"
                variant="outline"
                disabled={locked || item.disabled}
                onClick={() => invoke(item.id)}
              >
                {item.icon as ReactNode}
              </IconButton>
            ) : (
              <Button
                key={item.id}
                size="xs"
                variant={
                  actions?.find((action) => action.id === item.id)?.presentation === "primary" ? "primary" : "outline"
                }
                disabled={locked || item.disabled}
                onClick={() => invoke(item.id)}
              >
                {item.icon as ReactNode}
                {item.label}
              </Button>
            ),
          )}
        {props.settings && menu.length > 0 && (
          <ResourceActionMenu actions={menu}>
            <IconButton aria-label={props.settings.menuLabel} size="xs" variant="outline" disabled={locked}>
              <WorkbenchIcon name="Ellipsis" size={14} />
            </IconButton>
          </ResourceActionMenu>
        )}
        {alert && !props.settings ? <ActionErrorSlot edge="below">{alert}</ActionErrorSlot> : null}
      </HStack>
      {props.settings ? alert : null}
    </>
  );
  const form = (
    <TreeParamsDialog
      inline={Boolean(inline)}
      disabled={locked || Boolean(inline && (!edit || edit.disabled))}
      workbench={workbench}
      request={locked && !inline ? null : request}
      renderParamField={renderParamField}
      onClose={() => setRequest((current) => (current === request ? null : current))}
    />
  );
  if (!inline)
    return (
      <>
        {toolbar}
        {form}
      </>
    );
  return (
    <Box borderTopWidth="1px" borderColor="border.subtle" pt="sm">
      <SettingsGroup
        headingAs="h3"
        title={
          <Button
            variant="ghost"
            size="sm"
            maxW="full"
            h="auto"
            minH="8"
            whiteSpace="normal"
            overflowWrap="anywhere"
            textAlign="start"
            aria-expanded={Boolean(request)}
            disabled={locked || !edit || edit.disabled}
            onClick={() => (request ? setRequest(null) : invoke(inline.id))}
          >
            <WorkbenchIcon name={request ? "ChevronDown" : "ChevronRight"} size={14} />
            {inline.title}
          </Button>
        }
        actions={toolbar}
      >
        {form}
      </SettingsGroup>
    </Box>
  );
};
