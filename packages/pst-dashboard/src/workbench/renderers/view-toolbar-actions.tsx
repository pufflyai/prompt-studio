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
  settings?: {
    menuLabel: string;
    disabled: boolean;
    group?: boolean;
    inline?: { groupId: string; title: string; id: string };
  };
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
const useSettingsLocks = ({ workbench, settings }: ViewToolbarActionsProps) => {
  const guard = settingsLeaveGuard(workbench);
  const draft = useSyncExternalStore(guard.subscribe, guard.getActions);
  const disabled = Boolean(settings && (settings.disabled || draft?.saving));
  const locked = disabled || Boolean(settings && draft?.dirty);
  const dirty = settings?.inline && guard.getDirtyGroups().has(settings.inline.groupId);
  return { disabled, locked, dirty };
};

export const ViewToolbarActions = (props: ViewToolbarActionsProps) => {
  const { workbench, context, renderParamField } = props;
  const actions = uniqueToolbarActions(props.actions);
  const inline = props.settings?.inline;
  const [collapsed, setCollapsed] = useState(false);
  const { disabled, locked, dirty } = useSettingsLocks(props);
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
    available.current = locked ? items.filter((item) => item.id === inline?.id && !disabled) : items;
    return () => {
      available.current = [];
    };
  }, [items, locked, inline, disabled]);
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
  const expanded = Boolean(request) && !collapsed;
  const boundArgs = actions?.find((action) => action.id === inline?.id)?.args;
  useLayoutEffect(() => {
    if (inline && request && !dirty && JSON.stringify(boundArgs) !== JSON.stringify(request.request.args))
      setRequest(null);
  }, [inline, request, dirty, boundArgs]);
  const form = (
    <TreeParamsDialog
      inlineGroup={inline?.groupId}
      disabled={inline ? props.settings?.disabled || !edit || edit.disabled : locked}
      workbench={workbench}
      request={locked && !inline ? null : request}
      renderParamField={
        renderParamField &&
        ((field) => {
          // An existing settings value may refer to a currently unavailable model.
          const args = request?.request.args;
          const saved =
            props.settings &&
            field.entry.type === "harness" &&
            args &&
            typeof args === "object" &&
            Object.hasOwn(args, field.entry.key);
          return renderParamField(saved ? { ...field, harness: { ...field.harness, preserveSettings: true } } : field);
        })
      }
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
            aria-expanded={expanded}
            disabled={disabled || !edit || edit.disabled}
            onClick={() => {
              if (request && !dirty) setRequest(null);
              else if (request) setCollapsed(!collapsed);
              else {
                setCollapsed(false);
                invoke(inline.id);
              }
            }}
          >
            <WorkbenchIcon name={expanded ? "ChevronDown" : "ChevronRight"} size={14} />
            {inline.title}
          </Button>
        }
        actions={toolbar}
      >
        <Box hidden={collapsed} inert={disabled}>
          {form}
        </Box>
      </SettingsGroup>
    </Box>
  );
};
