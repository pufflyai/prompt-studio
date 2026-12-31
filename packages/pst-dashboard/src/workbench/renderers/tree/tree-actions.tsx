import { HStack, Text } from "@chakra-ui/react";
import { PaletteShortcut, type TreeListAction, type TreeListActionMenuItem } from "@pstdio/ui";
import type {
  ContextKeyValue,
  MenuPath,
  RegisteredCommand,
  TreeAction,
  WorkbenchCommandExecutionContext,
  WorkbenchCoreContributionContext,
} from "../../model";
import { matchesContextExpression, scopeWorkbenchResourceContextValues } from "../../model";
import { reportUserActionError } from "../../model/shared/run-user-action";
import { hasCommandParameters } from "../../shell/command-palette/command-palette-params";
import type { CommandParamsRequest } from "../../shell/command-palette/command-params-dialog";
import { WorkbenchShortcutHint } from "../../shell/keybindings/shortcut-hint";
import { createMenuItemGroups } from "../../shell/menus/command-menu-items";
import { withLeadingSeparator } from "../../shell/menus/menu-entries";
import { WorkbenchIcon } from "../../shell/shared/icon";

export interface TreeActionParamsRequest {
  request: CommandParamsRequest;
  sectionId?: string;
  icon?: string;
  inlineInput?: TreeAction["inlineInput"];
  run: (args: unknown, onAdmitted?: () => void) => Promise<void>;
}

interface CreateTreeActionItemsInput {
  actions?: TreeAction[];
  workbench: WorkbenchCoreContributionContext;
  context?: WorkbenchCommandExecutionContext;
  onCommandError?: (error: unknown) => void;
  onRequestParams?: (request: TreeActionParamsRequest) => void;
}

interface CreateTreeContextMenuItemsInput {
  settings?: boolean;
  actions?: TreeAction[];
  menuPath?: MenuPath;
  workbench: WorkbenchCoreContributionContext;
  context?: WorkbenchCommandExecutionContext;
  onCommandError?: (error: unknown) => void;
  onRequestParams?: (request: TreeActionParamsRequest) => void;
}

const commandContextValues = (
  workbench: WorkbenchCoreContributionContext,
  context: WorkbenchCommandExecutionContext | undefined,
): Record<string, ContextKeyValue> =>
  context?.resource
    ? scopeWorkbenchResourceContextValues(workbench.context.snapshot(), context.resource)
    : workbench.context.snapshot();

const isRegisteredCommandVisible = (
  record: RegisteredCommand,
  args: unknown,
  contextValues: Record<string, ContextKeyValue>,
  context?: WorkbenchCommandExecutionContext,
) => {
  if (!matchesContextExpression(contextValues, record.command.when)) return false;
  return record.handler.isVisible?.(args, context) !== false;
};

const executeTreeAction = async (input: {
  action: TreeAction;
  workbench: WorkbenchCoreContributionContext;
  args?: unknown;
  context?: WorkbenchCommandExecutionContext;
}) => {
  const { action, args, context, workbench } = input;
  if (action.copyText !== undefined) {
    await navigator.clipboard.writeText(action.copyText);
    return;
  }
  const record = action.commandId ? workbench.commands.getCommand(action.commandId) : undefined;
  const resolvedArgs = args ?? action.args;
  await (record
    ? workbench.commands.executeCommand(record.command.id, resolvedArgs, context)
    : action.run?.(resolvedArgs, context));
};

const runTreeAction = async (input: {
  action: TreeAction;
  workbench: WorkbenchCoreContributionContext;
  onCommandError?: (error: unknown) => void;
  args?: unknown;
  context?: WorkbenchCommandExecutionContext;
}) => {
  const { action, args, context, onCommandError, workbench } = input;
  try {
    await executeTreeAction({ action, args, context, workbench });
  } catch (error) {
    if (onCommandError) onCommandError(error);
    else reportUserActionError(workbench, action.label ?? "Action", error);
    throw error;
  }
};

const resolveTreeActionCommand = (workbench: WorkbenchCoreContributionContext, action: TreeAction) => {
  if (!action.commandId) return undefined;
  return workbench.commands.getCommand(action.commandId);
};

const isTreeActionVisible = (
  workbench: WorkbenchCoreContributionContext,
  action: TreeAction,
  contextValues: Record<string, ContextKeyValue>,
  context?: WorkbenchCommandExecutionContext,
) => {
  if (!matchesContextExpression(contextValues, action.when)) return false;

  const record = resolveTreeActionCommand(workbench, action);
  if (action.commandId && !record) return false;

  return record ? isRegisteredCommandVisible(record, action.args, contextValues, context) : true;
};

const isTreeActionEnabled = (
  workbench: WorkbenchCoreContributionContext,
  action: TreeAction,
  context?: WorkbenchCommandExecutionContext,
) => {
  if (action.disabled) return false;

  const record = resolveTreeActionCommand(workbench, action);
  return record ? workbench.commands.isCommandEnabled(record.command.id, action.args, context) : true;
};

const treeActionHint = (workbench: WorkbenchCoreContributionContext, action: TreeAction) =>
  action.commandId
    ? workbench.keyboard.hint({ kind: "command", commandId: action.commandId, args: action.args })
    : undefined;

const createTreeActionMenuItems = (input: CreateTreeContextMenuItemsInput) => {
  const { actions = [], context, onCommandError, onRequestParams, workbench } = input;
  if (actions.length === 0) return [];
  const contextValues = commandContextValues(workbench, context);
  const items: TreeListActionMenuItem[] = [];

  for (const action of actions) {
    if (!isTreeActionVisible(workbench, action, contextValues, context)) continue;

    const record = resolveTreeActionCommand(workbench, action);
    const label = action.label ?? record?.command.label;
    if (!label) continue;

    const icon = action.icon ?? record?.command.icon;
    const disabled = !isTreeActionEnabled(workbench, action, context);
    const settingsSubmission =
      input.settings && record?.source === "extension" && action.confirmOnSubmitFor
        ? { extensionId: action.confirmOnSubmitFor, registration: record }
        : undefined;
    const requestParams =
      hasCommandParameters(action.params) && onRequestParams
        ? () =>
            onRequestParams({
              inlineInput: action.inlineInput,
              icon,
              request: {
                record: {
                  command: {
                    id: action.commandId ?? action.id,
                    label,
                    params: action.params,
                    resourceMutation: action.resourceMutation ?? record?.command.resourceMutation,
                  },
                },
                label,
                submitLabel: action.submitLabel,
                args: action.args,
                context,
              },
              run: (args, onAdmitted) =>
                executeTreeAction({
                  action,
                  args,
                  context: onAdmitted || settingsSubmission ? { ...context, onAdmitted, settingsSubmission } : context,
                  workbench,
                }),
            })
        : undefined;
    items.push({
      id: action.id,
      actionLayout: action.actionLayout,
      label,
      commandId: record?.command.id ?? action.commandId ?? action.inlineInput?.commandId,
      icon: icon ? <WorkbenchIcon name={icon} /> : undefined,
      endContent: action.commandId ? (
        <WorkbenchShortcutHint
          menu
          workbench={workbench}
          action={{ kind: "command", commandId: action.commandId, args: action.args }}
        />
      ) : undefined,
      disabled,
      runOnSelect: Boolean(
        action.copyText !== undefined || action.copyResultToClipboard || record?.command.copyResultToClipboard,
      ),
      onAction: () => {
        if (disabled) return;
        if (requestParams) {
          requestParams();
          return;
        }
        void runTreeAction({ action, context, workbench, onCommandError }).catch(() => undefined);
      },
    });
  }

  return items;
};

export const createTreeContextMenuItems = (input: CreateTreeContextMenuItemsInput) => {
  const actionItems = createTreeActionMenuItems(input);
  const { regularItems, kernelItems } = input.menuPath
    ? createMenuItemGroups({ ...input, menuPath: input.menuPath })
    : { regularItems: [], kernelItems: [] };
  const visibleRegularItems = [...actionItems, ...regularItems];

  return [...visibleRegularItems, ...withLeadingSeparator(kernelItems, visibleRegularItems.length > 0)];
};

export const createTreeActionItems = (input: CreateTreeActionItemsInput) => {
  const { actions = [], context, onCommandError, onRequestParams, workbench } = input;
  if (actions.length === 0) return [];
  const contextValues = commandContextValues(workbench, context);
  const items: TreeListAction[] = [];

  for (const action of actions) {
    if (
      !isTreeActionVisible(workbench, action, contextValues, context) ||
      !isTreeActionEnabled(workbench, action, context)
    )
      continue;

    const record = resolveTreeActionCommand(workbench, action);
    const label = action.label ?? record?.command.label;
    if (!label) continue;

    const icon = action.icon ?? record?.command.icon;
    const binding = treeActionHint(workbench, action);
    const requestParams =
      hasCommandParameters(action.params) && onRequestParams
        ? () =>
            onRequestParams({
              inlineInput: action.inlineInput,
              icon,
              request: {
                record: {
                  command: {
                    id: action.commandId ?? action.id,
                    label,
                    params: action.params,
                    resourceMutation: action.resourceMutation ?? record?.command.resourceMutation,
                  },
                },
                label,
                submitLabel: action.submitLabel,
                args: action.args,
                context,
              },
              run: (args, onAdmitted) =>
                executeTreeAction({
                  action,
                  args,
                  context: onAdmitted ? { ...context, onAdmitted } : context,
                  workbench,
                }),
            })
        : undefined;
    items.push({
      id: action.id,
      label,
      icon: icon ? <WorkbenchIcon name={icon} /> : undefined,
      tooltip: binding ? (
        <HStack gap="2">
          <Text>{label}</Text>
          <PaletteShortcut binding={binding} />
        </HStack>
      ) : undefined,
      onAction: () => {
        if (requestParams) {
          requestParams();
          return;
        }
        void runTreeAction({ action, context, workbench, onCommandError }).catch(() => undefined);
      },
    });
  }

  return items;
};
