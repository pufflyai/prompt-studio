import type {
  MenuItem,
  MenuPath,
  WorkbenchCommandExecutionContext,
  WorkbenchCoreContributionContext,
} from "../../model";
import { scopeWorkbenchResourceContextValues } from "../../model";
import type { TreeActionParamsRequest } from "../../renderers/tree/tree-actions";
import { hasCommandParameters, resolveCommandResourceParams } from "../command-palette/command-palette-params";
import { resolveMenuItemState } from "./menu-item-state";

export type ActionItem = MenuItem & { id: string; actionLayout?: import("@pstdio/sdk/extensions").ViewNode[] };
export interface ResolveMenuEntriesInput {
  workbench: WorkbenchCoreContributionContext;
  menuPath: MenuPath;
  items?: readonly ActionItem[];
  inline?: readonly ActionItem[];
  context?: WorkbenchCommandExecutionContext;
  onRequestParams?: (request: TreeActionParamsRequest, item: ActionItem) => void;
}

const commandContextValues = (
  workbench: WorkbenchCoreContributionContext,
  context: WorkbenchCommandExecutionContext | undefined,
) =>
  context?.resource
    ? scopeWorkbenchResourceContextValues(workbench.context.snapshot(), context.resource)
    : workbench.context.snapshot();

export const withLeadingSeparator = <T extends { separatorBefore?: boolean }>(items: T[], enabled: boolean) => {
  if (!enabled || items.length === 0) return items;
  const [first, ...rest] = items;
  return [{ ...first, separatorBefore: true }, ...rest];
};

// Menu state without presentation, so native menus and webview bridges share one
// source for visibility, availability, and execution.
export const resolveMenuEntries = (input: ResolveMenuEntriesInput) => {
  const { menuPath, onRequestParams, workbench } = input;
  const captured = workbench.viewers.captureContext(input.context?.placement);
  const context = {
    projectId: captured.projectId,
    removalVersion: captured.removalVersion,
    isViewerCurrent: captured.isViewerCurrent,
    ...input.context,
  };
  const contextValues = commandContextValues(workbench, context);

  const items: readonly ActionItem[] = input.items ?? [
    ...(input.inline ?? []),
    ...workbench.layout.listMenuItems(menuPath),
  ];
  return items.flatMap((action) => {
    const record = workbench.commands.getCommand(action.commandId);
    if (!record) return [];
    const state = resolveMenuItemState(action, record, contextValues, context);
    if (!state) return [];

    const { args } = action;
    const label = action.label ?? record.command.label;
    const requestParams =
      hasCommandParameters(record.command.params) && onRequestParams
        ? () =>
            onRequestParams(
              {
                request: { record: { command: record.command }, label, args, context },
                run: async (nextArgs, onAdmitted) => {
                  await workbench.commands.executeCommand(record.command.id, nextArgs, { ...context, onAdmitted });
                },
              },
              action,
            )
        : undefined;
    // Resolves when the command finishes or the parameter form opens; rejects when the command fails.
    const run = async () => {
      if (requestParams) {
        requestParams();
        return;
      }
      const bound = resolveCommandResourceParams(record.command.params, args, context);
      const resolvedArgs = Object.keys(bound).length
        ? { ...(typeof args === "object" && args !== null ? args : {}), ...bound }
        : args;
      await workbench.commands.executeCommand(record.command.id, resolvedArgs, context);
    };

    return [
      {
        id: action.id,
        ...(action.actionLayout && { actionLayout: action.actionLayout }),
        action: {
          kind: "command" as const,
          commandId: action.sourceCommandId ?? record.command.id,
          ...(args === undefined ? {} : { args }),
        },
        label,
        group: action.resourceGroup,
        selected: action.selected,
        closeOnSelect: action.closeOnSelect,
        commandId: action.sourceCommandId ?? record.command.id,
        description: state.description,
        disabledReason: state.disabledReason,
        icon: action.icon ?? record.command.icon,
        iconSrc: action.iconSrc,
        external: action.external,
        binding: workbench.keyboard.hint({
          kind: "command",
          commandId: action.sourceCommandId ?? record.command.id,
          ...(args === undefined ? {} : { args }),
        }),
        kernel: action.group === "kernel",
        disabled: state.disabled,
        readOnly: state.readOnly,
        separatorBefore: action.separatorBefore,
        runOnSelect: record.command.copyResultToClipboard === true,
        run: state.readOnly ? undefined : run,
      },
    ];
  });
};

export type MenuEntry = ReturnType<typeof resolveMenuEntries>[number];

export const orderMenuEntries = <T extends { kernel: boolean; separatorBefore?: boolean }>(entries: T[]) => {
  const regular = entries.filter((entry) => !entry.kernel);
  const kernel = entries.filter((entry) => entry.kernel);
  return [...regular, ...withLeadingSeparator(kernel, regular.length > 0)];
};
