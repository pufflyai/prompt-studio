import type { TreeListActionMenuItem } from "@pstdio/ui";
import type { ResourceRef, TreeAction, WorkbenchCore } from "../../model";
import { resolveCommandResourceParams } from "../../shell/command-palette/command-palette-params";
import { createMenuItems } from "../../shell/menus/command-menu-items";
import { resolveResourceActionMenu } from "../../shell/menus/resource-action-menu";
import type { TreeActionParamsRequest } from "./tree-actions";

interface TreeResourceMenuInput {
  workbench: WorkbenchCore;
  resource: ResourceRef;
  actions?: TreeAction[];
  treeItems: TreeListActionMenuItem[];
  onCommandError?: (error: unknown) => void;
  onRequestParams?: (request: TreeActionParamsRequest) => void;
}

const recordArgs = (args: unknown) => {
  if (args === undefined) return {};
  if (args && typeof args === "object" && !Array.isArray(args)) return args as Record<string, unknown>;
};

const sameArgs = (left: Record<string, unknown> | undefined, right: Record<string, unknown>) =>
  left &&
  Object.keys(left).length === Object.keys(right).length &&
  Object.keys(left).every((key) => Object.hasOwn(right, key) && Object.is(left[key], right[key]));

export const mergeTreeResourceMenu = (input: TreeResourceMenuInput) => {
  const { workbench, resource, actions, treeItems, onCommandError, onRequestParams } = input;
  const menu = resolveResourceActionMenu(workbench, resource, onRequestParams);
  if (!menu) return treeItems;
  const registered = new Map(workbench.layout.listMenuItems(menu.menuPath).map((item) => [item.id, item]));
  const visible = new Map(treeItems.map((item) => [item.id, item]));
  const inlineByMenuId = new Map<string, TreeAction>();
  const replaced = new Set<TreeListActionMenuItem>();
  const sharedItems = createMenuItems({
    ...menu,
    onCommandError,
    onRequestParams: (request, item) => {
      const inline = inlineByMenuId.get(item.id);
      menu.onRequestParams(inline ? { ...request, inlineInput: inline.inlineInput, icon: inline.icon } : request, item);
    },
  }).map((item) => {
    const shared = { ...item, group: item.group ?? menu.group };
    const registration = registered.get(item.id);
    const command = registration && workbench.commands.getCommand(registration.commandId)?.command;
    if (!registration || !command) return shared;
    const args = recordArgs(registration.args);
    if (!args) return shared;
    const boundArgs = {
      ...args,
      ...resolveCommandResourceParams(command.params, registration.args, menu.context),
    };
    const inline = actions?.find(
      (action) =>
        action.inlineInput &&
        visible.get(action.id)?.label === item.label &&
        (action.inlineInput.commandId ?? action.commandId) === item.commandId &&
        sameArgs(recordArgs(action.args), boundArgs),
    );
    const treeItem = inline && visible.get(inline.id);
    if (inline && treeItem) {
      inlineByMenuId.set(item.id, inline);
      replaced.add(treeItem);
    }
    return treeItem ? { ...shared, disabled: item.disabled || treeItem.disabled } : shared;
  });
  return [...sharedItems, ...treeItems.filter((item) => !replaced.has(item))];
};
