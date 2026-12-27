import { contributionRefId, type ResourceRef } from "@pstdio/sdk/extensions";
import type { RegisteredWorkbenchView, WorkbenchCore, WorkbenchPageContribution } from "../../model";
import { resourceMatchesConstraint } from "../../model/shared/contributions/reference-id";

// A document selector changes the presented file, not the resource's Activity identity.
// Navigation trees also carry their owner's resource but do not present its discussion.
export const presentsResourceActivity = (
  resource: ResourceRef | undefined,
  viewKind: string | undefined,
  pages: readonly WorkbenchPageContribution[],
  viewId: string | undefined,
  resolveViewId: (ref: import("@pstdio/sdk/extensions").ViewRef) => string | undefined,
) => {
  if (!resource || viewKind === "tree") return false;
  const documentPages = pages.filter(
    (page) => page.document && page.resource && resourceMatchesConstraint(page.resource, resource),
  );
  if (!documentPages.length) return true;
  return documentPages.some((page) => {
    if (page.main.kind !== "view" || resolveViewId(page.main.view) !== viewId) return false;
    if (!page.document) return false;
    const selected = resource.metadata?.[page.document.metadataKey];
    return typeof selected !== "string" || selected.length === 0;
  });
};

/** The same rule for a placed view, read from the workbench's registered pages. */
export const viewPresentsResourceActivity = (
  workbench: WorkbenchCore,
  view: RegisteredWorkbenchView | undefined,
  resource: ResourceRef | undefined,
) =>
  presentsResourceActivity(
    resource,
    view?.body.kind,
    workbench.pages.listPages(),
    view?.id,
    (ref) => workbench.views.getView(contributionRefId(ref))?.id,
  );
