import { type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import { pageResourceStorageKey } from "pstdio-api-contracts";
import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import { canonicalResourceRef } from "../../shared/contributions/resource-identity";
import type { WorkbenchPageContribution, WorkbenchPageResourceCodec } from "./page-registry-types";
import { pageStateOwnerKey } from "./page-state-key";

export const pageResourceContextKey = (
  page: WorkbenchPageContribution | undefined,
  resource: ResourceRef | undefined,
) =>
  JSON.stringify([
    resourceKey(resource && canonicalResourceRef(resource)),
    page?.document ? (resource?.metadata?.[page.document.metadataKey] ?? null) : null,
  ]);

export const pageResourceInstanceKey = (
  page: WorkbenchPageContribution,
  resource: ResourceRef,
  resources: WorkbenchPageResourceCodec,
) => {
  const normalized = resources.normalize(resource);
  if (page.document && page.resource && resourceMatchesConstraint(page.resource, normalized))
    return pageStateOwnerKey(page, normalized, resources);
  return pageResourceStorageKey(normalized, resources);
};
