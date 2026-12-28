import { Button, IconButton } from "@chakra-ui/react";
import { ActionLayout, Tooltip } from "@pstdio/ui";
import type { ResourceRef, WorkbenchPanelRenderInput } from "../model";
import { createMenuItems } from "../shell/menus/command-menu-items";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";
import { viewActions } from "./view-actions";

/** The resource a view shows now, with pending changes applied. */
export const useViewResource = ({ workbench, instance }: WorkbenchPanelRenderInput) => {
  "use no memo";
  useWorkbenchStore(workbench.resources.preview.store, (state) => state.changes);
  const subject = instance.resource;
  const kind = subject && workbench.resources.getKind(subject.type, subject.extensionId);
  const current = kind?.resolve && subject ? kind.resolve(subject) : subject;
  return current && workbench.resources.preview.resolve(current);
};

/** Buttons for a view's actions, keyed by the element that declares them. An icon stands for its action unless it is primary. */
export const useViewActions = (
  input: WorkbenchPanelRenderInput,
  viewId: string,
  resource: ResourceRef | undefined,
  options: { ownerOnly: boolean },
) => {
  // Command state is read from registries that change without a new reference.
  "use no memo";
  const { workbench, instance } = input;
  useWorkbenchStore(workbench.commands.store, (state) => state.commands);
  useWorkbenchStore(workbench.context.store, (state) => state.values);
  const items = createMenuItems({
    workbench,
    menuPath: [],
    items: viewActions(workbench, { viewId, resource, ownerOnly: options.ownerOnly, buttons: true }),
    context: { resource, placement: instance.placementIdentity, projectId: workbench.pages.store.getState().projectId },
    onRequestParams: ({ request }) =>
      workbench.commandPalette.requestParams({ ...request, submitLabel: request.label }),
  });
  const children = workbench.views.getView(viewId)?.content?.children ?? [];
  return new Map(
    items.map((item) => {
      const child = children.find((_, index) => item.id === `${viewId}:${index}`);
      const primary = child?.kind === "action" && child.variant === "primary";
      const icon = typeof item.icon === "function" ? null : item.icon;
      const button = {
        "data-view-action": item.id,
        size: "xs",
        "aria-label": item.label,
        disabled: item.disabled,
        onClick: () => item.onAction?.(),
      } as const;
      return [
        item.id,
        icon && !primary ? (
          <Tooltip key={item.id} content={item.description ?? item.label}>
            <IconButton {...button} variant="ghost">
              {icon}
            </IconButton>
          </Tooltip>
        ) : (
          <Button key={item.id} {...button} variant={primary ? "primary" : "ghost"} title={item.description}>
            <ActionLayout layout={item.actionLayout} icon={icon} label={item.label} />
          </Button>
        ),
      ];
    }),
  );
};
