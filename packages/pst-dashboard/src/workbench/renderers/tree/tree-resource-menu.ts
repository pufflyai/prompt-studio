import type { TreeListActionMenuItem } from "@pstdio/ui";
import type { ResourceRef, TreeAction, WorkbenchCore } from "../../model";
import { resolveCommandResourceParams } from "../../shell/command-palette/command-palette-params";
import { createMenuItems } from "../../shell/menus/command-menu-items";
import { resolveResourceActionMenu } from "../../shell/menus/resource-action-menu";
import { actionsGroup } from "../../shell/menus/resource-actions";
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

const sameArgs = (left: Record<string, unknown> | undefined, right: Record<string, unknown> | undefined) =>
  left &&
  right &&
  Object.keys(left).length === Object.keys(right).length &&
  Object.keys(left).every((key) => Object.hasOwn(right, key) && Object.is(left[key], right[key]));

export const mergeTreeResourceMenu = (input: TreeResourceMenuInput) => {
  const { workbench, resource, actions, treeItems, onCommandError, onRequestParams } = input;
  const menu = resolveResourceActionMenu(workbench, resource, onRequestParams);
  if (!menu) return treeItems;
  const registered = new Map(
    [...menu.inline, ...workbench.layout.listMenuItems(menu.menuPath)].map((item) => [item.id, item]),
  );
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
    const shared = { ...item, group: item.group ?? actionsGroup };
    const registration = registered.get(item.id);
    const schema = registration && workbench.commands.getCommand(registration.commandId)?.command.params;
    if (!registration || !schema) return shared;
    const args = recordArgs(registration.args);
    if (!args) return shared;
    const boundArgs = {
      ...args,
      ...resolveCommandResourceParams(schema, registration.args, menu.context),
    };
    const inline = actions?.find((action) => {
      const presentation = action.inlineInput;
      if (!presentation || visible.get(action.id)?.label !== item.label) return false;
      if ((presentation.commandId ?? action.commandId) !== item.commandId) return false;
      const sharedParam = schema[presentation.field];
      if (sharedParam?.type !== "text") return false;
      return (
        sameArgs(recordArgs(action.params?.[presentation.field]), recordArgs(sharedParam)) &&
        sameArgs(recordArgs(action.args), boundArgs) &&
        Object.entries(schema).every(
          ([key, param]) =>
            key === presentation.field || (param.resolvedFrom === "resource" && boundArgs[key] !== undefined),
        )
      );
    });
    const treeItem = inline && visible.get(inline.id);
    if (inline && treeItem) {
      inlineByMenuId.set(item.id, inline);
      replaced.add(treeItem);
    }
    return treeItem ? { ...shared, disabled: item.disabled || treeItem.disabled } : shared;
  });
  return [...sharedItems, ...treeItems.filter((item) => !replaced.has(item))];
};
