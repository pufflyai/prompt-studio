import { Button } from "@chakra-ui/react";
import { ActionLayout } from "@pstdio/ui";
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

/** Buttons for a view's actions, keyed by the element that declares them. */
export const useViewActions = (
  input: WorkbenchPanelRenderInput,
  viewId: string,
  resource: ResourceRef | undefined,
  ownerOnly: boolean,
) => {
  // Command state is read from registries that change without a new reference.
  "use no memo";
  const { workbench, instance } = input;
  useWorkbenchStore(workbench.commands.store, (state) => state.commands);
  useWorkbenchStore(workbench.context.store, (state) => state.values);
  const items = createMenuItems({
    workbench,
    menuPath: [],
    items: viewActions(workbench, { viewId, resource, ownerOnly }),
    context: { resource, placement: instance.placementIdentity, projectId: workbench.pages.store.getState().projectId },
    onRequestParams: ({ request }) => workbench.commandPalette.requestParams(request),
  });
  return new Map(
    items.map((item) => [
      item.id,
      <Button
        key={item.id}
        data-view-action={item.id}
        size="xs"
        variant="ghost"
        aria-label={item.label}
        title={item.description}
        disabled={item.disabled}
        onClick={() => item.onAction?.()}
      >
        <ActionLayout
          layout={item.actionLayout}
          icon={typeof item.icon === "function" ? null : item.icon}
          label={item.label}
        />
      </Button>,
    ]),
  );
};
