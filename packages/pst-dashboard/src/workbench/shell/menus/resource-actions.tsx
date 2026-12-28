import { Icon } from "@chakra-ui/react";
import type { ResourceContextAction, TreeListActionMenuItem } from "@pstdio/ui";
import { useEffect, useState } from "react";
import type { ResourceRef, WorkbenchCoreContributionContext } from "../../model";
import { workbenchPageLocationMenuPath } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { type CreateMenuItemsInput, createMenuItems } from "./command-menu-items";
import { resolveResourceActionMenu, subscribeResourceKinds } from "./resource-action-menu";

export const toResourceContextAction = (item: TreeListActionMenuItem): ResourceContextAction => ({
  key: item.id,
  label: item.label,
  commandId: item.commandId,
  isSelected: item.selected,
  closeOnSelect: item.closeOnSelect,
  icon: typeof item.icon === "function" ? <Icon as={item.icon} boxSize="16px" /> : item.icon,
  ...(item.actionLayout && { actionLayout: item.actionLayout }),
  endContent: item.endContent,
  isDisabled: item.disabled,
  separatorBefore: item.separatorBefore,
  onSelect: item.runOnSelect ? () => item.onAction?.() : undefined,
  onClick: item.runOnSelect ? undefined : () => item.onAction?.(),
});
/** What the menu's subject can do comes first and needs no heading. */
export const actionsGroup: NonNullable<ResourceContextAction["group"]> = { id: "actions" };

export const createWorkbenchResourceActions = (
  workbench: WorkbenchCoreContributionContext,
  subject: ResourceRef,
  options: Pick<CreateMenuItemsInput, "onRequestParams" | "onCommandError" | "context"> = {},
) => {
  const menu = resolveResourceActionMenu(workbench, subject, options.onRequestParams);
  if (!menu) return [];
  return createMenuItems({
    ...menu,
    context: { ...options.context, resource: menu.context.resource },
    onCommandError: options.onCommandError,
  }).map((item) => ({
    ...toResourceContextAction(item),
    group: item.group ?? actionsGroup,
  }));
};
export const createWorkbenchLocationActions = (
  workbench: WorkbenchCoreContributionContext,
  resource: ResourceRef | undefined,
) =>
  createMenuItems({
    menuPath: workbenchPageLocationMenuPath,
    workbench,
    context: resource ? { resource } : undefined,
    onRequestParams: ({ request }) => workbench.commandPalette.requestParams(request),
  }).map(toResourceContextAction);
export const useWorkbenchResourceActionResolver = (workbench: WorkbenchCoreContributionContext) => {
  useWorkbenchStore(workbench.resources.preview.store, (state) => state.changes);
  const kinds = useWorkbenchStore(workbench.resources.store, (state) => state.kinds);
  useWorkbenchStore(workbench.resources.store, (state) => state.actions);
  const [, refresh] = useState(0);
  useEffect(() => subscribeResourceKinds(Object.values(kinds), () => refresh((revision) => revision + 1)), [kinds]);
  useWorkbenchStore(workbench.commands.store, (state) => state.commands);
  useWorkbenchStore(workbench.context.store, (state) => state.values);
  useWorkbenchStore(workbench.layout.menuStore, (state) => state.itemsByPath);
  useWorkbenchStore(workbench.views.store, (state) => state.views);
  return (resource: ResourceRef) => createWorkbenchResourceActions(workbench, resource);
};
