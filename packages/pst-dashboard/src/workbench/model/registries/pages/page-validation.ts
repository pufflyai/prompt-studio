import type { ResourceRef } from "@pstdio/sdk/extensions";
import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import { canOpenPageWithoutResource } from "./page-content";
import type { WorkbenchPageContribution } from "./page-registry-types";

export const validateWorkbenchPage = (page: WorkbenchPageContribution) => {
  if (page.ref.kind !== "page" || !page.ref.extensionId || !page.ref.id)
    throw new Error(`Page "${page.id}" must declare a normalized page ref`);
  if (page.path.startsWith("/") || page.path.endsWith("/"))
    throw new Error(`Page "${page.id}" must declare a normalized path`);
  if (page.view && page.defaultPage)
    throw new Error(`Page "${page.id}" must declare either a view or the default page of its group`);
  if (page.defaultPage && (page.resource || page.document || page.panelView))
    throw new Error(`Page group "${page.id}" cannot declare a resource, document or panel view`);
  if (page.document && (!page.resource || !page.document.metadataKey.trim()))
    throw new Error(`Page "${page.id}" requires a document metadata key and routed resource`);
  if (page.resource && page.resource.kinds.length === 0)
    throw new Error(`Page "${page.id}" must accept at least one resource kind`);
};

export const validatePageResourceTarget = (page: WorkbenchPageContribution, resource: ResourceRef | undefined) => {
  if (!resource) {
    if (canOpenPageWithoutResource(page)) return;
    throw new Error(`Page "${page.id}" requires a resource`);
  }
  if (!page.resource) throw new Error(`Page "${page.id}" does not accept a resource`);
  if (!resourceMatchesConstraint(page.resource, resource))
    throw new Error(`Page "${page.id}" does not accept resource kind "${resource.type}"`);
};
