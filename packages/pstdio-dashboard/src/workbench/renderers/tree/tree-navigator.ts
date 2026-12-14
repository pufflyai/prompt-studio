import {
  contributionRefId,
  type NavigationTargetPage,
  type NavigationTargetViewer,
  resourceKey,
} from "@pstdio/sdk/extensions";
import type { NavigationTarget, WorkbenchCore, WorkbenchPanelRegion, WorkbenchWidgetPlacement } from "../../model";
import { getWorkbenchRenderers } from "../../model";
import { resourceViewerBinding } from "../../model/controllers/resource-viewers/displayed-viewers";
import { canOpenPageWithoutResource } from "../../model/registries/pages/page-main";
import type { WorkbenchPageContribution } from "../../model/registries/pages/page-registry-types";
import { resourceMatchesConstraint } from "../../model/shared/contributions/reference-id";
import { reportUserActionError } from "../../model/shared/run-user-action";
import { shouldSelectTreeNodeForNavigationTarget } from "./tree-view-navigation";

interface TreeNavigationContext {
  workbench: WorkbenchCore;
  treeViewId: string;
  stateScope?: string;
  isSidenav?: boolean;
  hostRegion?: WorkbenchPanelRegion;
  owner?: WorkbenchWidgetPlacement;
  onOpenResourceError?: (error: unknown) => void;
}

const hasDocumentLocationOptions = (
  target: NavigationTargetPage,
  owner: WorkbenchWidgetPlacement,
  pages: WorkbenchPageContribution[],
) =>
  target.section ||
  target.position ||
  Object.keys(owner.pageContext?.params ?? {}).length > 0 ||
  pages.some((page) => Object.values(page.params ?? {}).some((parameter) => parameter.default !== undefined));

const ownedDocumentTarget = (target: NavigationTargetPage, context: TreeNavigationContext) => {
  const { hostRegion, owner, workbench } = context;
  if (!owner?.placementIdentity || !owner.pageContext || !owner.resource || !target.resource) return;
  if (resourceKey(owner.resource) !== resourceKey(target.resource)) return;
  const pages = workbench.pages.listPages();
  const targetId = contributionRefId(target.page);
  const page = pages.find((candidate) => contributionRefId(candidate.ref) === targetId);
  if (!page?.document || page.main.kind !== "view") return;

  const viewer: NavigationTargetViewer = {
    kind: "viewer",
    operation: "switch",
    from: owner.resource,
    resource: target.resource,
    section: target.section,
    position: target.position,
  };

  const ownerPageId = contributionRefId(owner.pageContext.page);
  if (ownerPageId === targetId) return { ...viewer, page: target.page };
  if (hostRegion !== "side" && hostRegion !== "secondary") return;
  if (page.modeId !== workbench.modes.getActiveModeId() || page.main.presentation !== "page") return;
  if (!page.resource || !resourceMatchesConstraint(page.resource, target.resource)) return;
  const path = target.resource.metadata?.[page.document.metadataKey];
  if (typeof path !== "string" || path.length === 0) return;
  const ownerPage = pages.find((candidate) => contributionRefId(candidate.ref) === ownerPageId);
  if (ownerPage?.main.kind !== "panels" || ownerPage.parentId !== page.parentId) return;
  if (hasDocumentLocationOptions(target, owner, [page, ownerPage])) return;
  const item = resourceViewerBinding(workbench, owner.placementIdentity);
  if (
    ownerPage?.document?.metadataKey === page.document.metadataKey &&
    item?.kind === "binding" &&
    contributionRefId(item.binding.view) === contributionRefId(page.main.view)
  )
    return viewer;
};

/** Document rows reuse their owning tab; other resource targets follow the tree's host panel. */
const hostedTreeTarget = (target: NavigationTarget, context: TreeNavigationContext): NavigationTarget => {
  const { hostRegion: region } = context;
  if (
    target.kind === "page" &&
    ![target.region, target.open, target.params, target.parent, target.intent].some(Boolean)
  ) {
    const viewer = ownedDocumentTarget(target, context);
    if (viewer) return viewer;
  }
  if (!region) return target;
  if (target.kind === "compound")
    return {
      ...target,
      targets: target.targets.map((item) => (item.resource && !item.region ? { ...item, region } : item)),
    };
  if ((target.kind === "page" || target.kind === "panel") && target.resource && !target.region)
    return { ...target, region };
  return target;
};

const tryEnterSidenavLevel = (context: TreeNavigationContext, target: NavigationTarget) => {
  if (!context.isSidenav || target.kind !== "page" || target.resource) return false;
  if (
    [target.region, target.open, target.params, target.parent, target.intent, target.section, target.position].some(
      Boolean,
    )
  )
    return false;

  const { modes, navigationTrees, pages } = context.workbench;
  const page = pages.listPages().find((page) => contributionRefId(page.ref) === contributionRefId(target.page));
  if (
    !page ||
    page.modeId !== modes.getActiveModeId() ||
    !canOpenPageWithoutResource(page) ||
    !navigationTrees.resolveOwner("page", page.id, "content")
  )
    return false;

  const { location, navigationLocation } = pages.store.getState();
  const current = navigationLocation === undefined ? location : navigationLocation;
  if (current && contributionRefId(current.page) === contributionRefId(page.ref)) return true;

  const parentPage = page.parentId ? pages.getPage(page.parentId) : undefined;
  let parent = current ?? undefined;
  while (parent && (!parentPage || contributionRefId(parent.page) !== contributionRefId(parentPage.ref)))
    parent = parent.parent;
  pages.setNavigationLocation({ page: page.ref, parent });
  return true;
};

const navigateTreeNode = (
  context: TreeNavigationContext,
  nodeId: string,
  intent: { id?: string; payload?: unknown } | undefined,
) => {
  if (intent?.id !== "target") return;

  const target = intent.payload as NavigationTarget;
  if (tryEnterSidenavLevel(context, target)) return;
  if (shouldSelectTreeNodeForNavigationTarget(target)) {
    getWorkbenchRenderers(context.workbench).setSelectedNode(context.treeViewId, nodeId, context.stateScope);
  }
  const invocation = context.owner && context.workbench.viewers.captureContext(context.owner.placementIdentity);
  void context.workbench.navigation.openTarget(hostedTreeTarget(target, context), invocation).catch((error) => {
    if (context.onOpenResourceError) context.onOpenResourceError(error);
    else reportUserActionError(context.workbench, "Open", error);
  });
};

// Share one handler across every list so unrelated list props do not replace row navigation callbacks.
export const createTreeNavigator =
  (context: TreeNavigationContext) => (event: { nodeId: string; intent?: { id?: string; payload?: unknown } }) =>
    navigateTreeNode(context, event.nodeId, event.intent);
