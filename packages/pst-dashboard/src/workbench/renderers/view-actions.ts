import { commandRefId } from "@pstdio/sdk/extensions";
import { text } from "pst-extensions/workbench";
import type { ResourceRef, WorkbenchCoreContributionContext } from "../model";
import type { ActionItem } from "../shell/menus/menu-entries";

interface Subject {
  viewId?: string;
  resource?: ResourceRef;
  selection?: boolean;
  ownerOnly?: boolean;
}

type Target = "selection" | "view" | { id: string; extensionId?: string };
const applies = (target: Target, ownerId: string, extensionId: string, { viewId, resource, selection }: Subject) => {
  if (target === "selection") return selection;
  if (target === "view") return ownerId === viewId;
  // Other views own their own controls. Rows reuse the resource owner’s actions.
  // Built-in workspace and session views can receive tools from several extensions.
  if (viewId && viewId !== ownerId && target.extensionId !== "pstdio") return false;
  return resource?.type === target.id && (resource.extensionId ?? "pstdio") === (target.extensionId ?? extensionId);
};

// Resolve the children of a view for its body, a row representing its resource,
// or an editor selection. Never install an alias command or a workbench menu.
export const viewActions = (
  workbench: WorkbenchCoreContributionContext,
  { viewId, resource, selection, ownerOnly }: Subject,
): ActionItem[] => {
  const matches = (condition: { metadata: object }) =>
    Object.entries(condition.metadata).every(([key, value]) => resource?.metadata?.[key] === value);
  return workbench.views.listViews().flatMap((view) => {
    const content = view.content;
    if (!content || (ownerOnly && view.id !== viewId)) return [];
    const { extensionId, children } = content;
    return children.flatMap((child, index) => {
      if (child.kind !== "action") return [];
      if (!applies(child.subject, view.id, extensionId, { viewId, resource, selection })) return [];
      if (child.when && !matches(child.when)) return [];
      return [
        {
          id: `${view.id}:${index}`,
          commandId: commandRefId({ ...child.command, extensionId }),
          label: child.label ? text(child.label) : undefined,
          icon: child.icon,
          actionLayout: child.layout,
          readOnly: !!child.disabledWhen && matches(child.disabledWhen),
          disabledReason: child.disabledReason ? text(child.disabledReason) : undefined,
        },
      ];
    });
  });
};
