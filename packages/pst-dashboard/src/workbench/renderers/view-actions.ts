import { commandRefId } from "@pstdio/sdk/extensions";
import { text } from "pst-extensions/workbench";
import type { ResourceRef, WorkbenchCoreContributionContext } from "../model";
import type { ActionItem } from "../shell/menus/menu-entries";

interface Subject {
  viewId?: string;
  resource?: ResourceRef;
  selection?: boolean;
  ownerOnly?: boolean;
  /** Only what a view shows as buttons. A resource's other actions are in that resource's menus. */
  buttons?: boolean;
  /** Only what the view offers for itself, without its resource's actions. */
  viewOnly?: boolean;
  /** The view's page or tab lists its actions in a menu, so an action placed there needs no button. */
  hasMenu?: boolean;
}

type Target = "selection" | "view" | { id: string; extensionId?: string };
const applies = (target: Target, ownerId: string, extensionId: string, subject: Subject) => {
  const { viewId, resource, selection } = subject;
  if (target === "selection") return selection;
  if (target === "view") return ownerId === viewId;
  // Other views own their own controls. Rows reuse the resource owner’s actions.
  // Built-in workspace and session views can receive tools from several extensions.
  if (viewId && viewId !== ownerId && target.extensionId !== "pstdio") return false;
  return resource?.type === target.id && (resource.extensionId ?? "pstdio") === (target.extensionId ?? extensionId);
};

/** The resource a view shows now, with pending changes applied. */
export const resolveViewResource = (
  workbench: Pick<WorkbenchCoreContributionContext, "resources">,
  subject: ResourceRef | undefined,
) => {
  const kind = subject && workbench.resources.getKind(subject.type, subject.extensionId);
  const current = kind?.resolve && subject ? kind.resolve(subject) : subject;
  return current && workbench.resources.preview.resolve(current);
};

// Resolve the children of a view for its body, a row representing its resource,
// or an editor selection. Never install an alias command or a workbench menu.
export const viewActions = (
  workbench: WorkbenchCoreContributionContext,
  { viewId, resource, selection, ownerOnly, buttons, viewOnly, hasMenu }: Subject,
): ActionItem[] => {
  const matches = (condition: { metadata: object }) =>
    Object.entries(condition.metadata).every(([key, value]) => resource?.metadata?.[key] === value);
  const showsHere = (action: { subject: Target; variant?: string; placement?: string; when?: { metadata: object } }) =>
    !(hasMenu && action.placement === "menu") &&
    (!viewOnly || action.subject === "view") &&
    (!buttons || action.subject === "view" || action.variant === "primary") &&
    (!action.when || matches(action.when));
  const actions = workbench.views.listViews().flatMap((view) => {
    const content = view.content;
    if (!content || (ownerOnly && view.id !== viewId)) return [];
    const { extensionId, children } = content;
    return children.flatMap((child, index) => {
      if (child.kind !== "action") return [];
      if (!applies(child.subject, view.id, extensionId, { viewId, resource, selection }) || !showsHere(child))
        return [];
      const commandId = commandRefId({ ...child.command, extensionId });
      // Every subject that applies here names the same resource, selection, or view.
      const subject = typeof child.subject === "string" ? child.subject : "resource";
      const own = view.id === viewId;
      const item = {
        id: `${view.id}:${index}`,
        commandId,
        label: child.label ? text(child.label) : undefined,
        icon: child.icon,
        actionLayout: child.layout,
        readOnly: !!child.disabledWhen && matches(child.disabledWhen),
        disabledReason: child.disabledReason ? text(child.disabledReason) : undefined,
      };
      return [{ item, own, key: JSON.stringify([commandId, subject]) }];
    });
  });
  const offered = resource && !viewId && !buttons ? workbench.resources.listActions() : [];
  const resourceActions = offered.flatMap((action) => {
    if (action.resource.id !== resource?.type) return [];
    if (action.resource.extensionId !== (resource.extensionId ?? "pstdio")) return [];
    if (action.when && !matches(action.when)) return [];
    const commandId = commandRefId(action.command);
    const item = {
      id: action.id,
      commandId,
      label: action.label ? text(action.label) : undefined,
      icon: action.icon,
      readOnly: !!action.disabledWhen && matches(action.disabledWhen),
      disabledReason: action.disabledReason ? text(action.disabledReason) : undefined,
    };
    return [{ item, own: false, key: JSON.stringify([commandId, "resource"]) }];
  });
  // Views that share a wrapper declare the same action. List it once, and prefer the current view's own.
  const listed = new Set(actions.filter(({ own }) => own).map(({ key }) => key));
  return [...resourceActions, ...actions].flatMap(({ item, own, key }) => {
    if (!own && listed.has(key)) return [];
    listed.add(key);
    return [item];
  });
};
