import { contributionRefId, type PageLocation } from "@pstdio/sdk/extensions";
import { useEffect, useRef } from "react";
import { getWorkbenchRenderers, getWorkbenchSelectionResourceKeys, type WorkbenchCore } from "../../model";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";
import { resolveTreeListSelection, resolveTreeSelectionIntent } from "./tree-list-selection";
import { treeSelectionAncestors } from "./tree-selection-ancestors";

/** The section that the open page shows. Its address leaves out the default one. */
const useOpenSection = (workbench: WorkbenchCore, location: PageLocation | undefined) => {
  const viewId = useWorkbenchStore(workbench.pages.store, ({ pages }) => {
    const page = Object.values(pages).find(
      ({ ref }) => ref.id === location?.page.id && ref.extensionId === location.page.extensionId,
    );
    return page?.main.kind === "view" ? contributionRefId(page.main.view) : undefined;
  });
  const body = useWorkbenchStore(workbench.views.store, ({ views }) => views[viewId ?? ""]?.body);
  if (body?.kind !== "tabs") return location?.tab;
  const { tabs } = body;
  return (tabs.find(({ id }) => id === location?.tab) ?? tabs.find(({ id }) => id === body.default) ?? tabs[0])?.id;
};

export const useTreeSelection = (
  workbench: WorkbenchCore,
  treeViewId: string,
  input: Parameters<typeof resolveTreeListSelection>[0] & { resourceNavigation?: boolean },
  stateScope?: string,
) => {
  const tab = useOpenSection(workbench, input.activeLocation);
  input = {
    ...input,
    activeLocation: input.activeLocation && { ...input.activeLocation, tab },
    resourceReferenceKey: (resource) => workbench.pages.resourceReferenceKey(resource),
  };
  const { sections, childrenByNodeId, resourceNavigation } = input;
  const selectedNodeIds = resolveTreeListSelection(input);
  const ids = typeof selectedNodeIds === "string" ? [selectedNodeIds] : (selectedNodeIds ?? []);
  const context = JSON.stringify([
    treeViewId,
    input.activeNodeId,
    input.activeSlot?.id,
    input.activeResource ? getWorkbenchSelectionResourceKeys(input.activeResource) : input.activeLocation,
    input.activeResource || input.activeLocation ? undefined : ids,
  ]);
  const key = JSON.stringify(ids);
  const intent = resolveTreeSelectionIntent(input);
  const revealed = useRef({ context, intent: undefined as string | undefined, selections: new Set<string>() });
  useEffect(() => {
    if (revealed.current.context !== context) revealed.current = { context, intent: undefined, selections: new Set() };
    if (intent && revealed.current.intent !== intent) revealed.current = { context, intent, selections: new Set() };
    // Partial reads can temporarily select the page before its resource row returns.
    // Revealing each selection once in its navigation context preserves a user's collapse.
    if (!ids.length || revealed.current.selections.has(key)) return;
    const ancestors = treeSelectionAncestors(sections, childrenByNodeId, ids);
    if (!ancestors) return;
    revealed.current.selections.add(key);
    const trees = getWorkbenchRenderers(workbench);
    for (const id of ancestors.nodes) trees.setNodeExpanded(treeViewId, id, true, stateScope);
    if (resourceNavigation) {
      trees.expandSections(treeViewId, ancestors.sections, stateScope);
    } else {
      for (const id of ancestors.sections) trees.setSectionExpanded(treeViewId, id, true, stateScope);
    }
  }, [workbench, treeViewId, stateScope, context, key, intent, ids, sections, childrenByNodeId, resourceNavigation]);
  return selectedNodeIds;
};
