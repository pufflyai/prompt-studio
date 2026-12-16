import type { PageLocation, ResourceRef } from "@pstdio/sdk/extensions";
import { pageResourceStorageKey } from "pstdio-api-contracts";
import { workbenchPageLocationKey } from "../../controllers/page-location/page-location-normalization";
import type { WorkbenchPageContribution, WorkbenchPageResourceCodec } from "./page-registry-types";

export const pageStateOwnerKey = (
  page: WorkbenchPageContribution,
  resource: ResourceRef | undefined,
  resources: WorkbenchPageResourceCodec,
) =>
  page.resource && resource
    ? `${page.id}|${JSON.stringify([
        pageResourceStorageKey(resources.normalize(resource), resources),
        page.document ? resource.metadata?.[page.document.metadataKey] : null,
      ])}`
    : page.id;

export const staticPageInstanceKey = (
  page: WorkbenchPageContribution,
  resource: ResourceRef | undefined,
  resources: WorkbenchPageResourceCodec,
) => (page.resource && resource ? pageStateOwnerKey(page, resource, resources) : "default");

export const ownsStaticPageInstance = (key: string, pageId: string, instanceKey: string) => {
  const owner = instanceKey === "default" ? pageId : instanceKey;
  return key === owner || key.startsWith(`${owner}|`);
};

export const pageStateKey = (
  page: WorkbenchPageContribution,
  location: PageLocation | undefined,
  resources: WorkbenchPageResourceCodec,
) => {
  if (page.resource) return pageStateOwnerKey(page, location?.resource, resources);
  return page.main.kind === "panels" && location
    ? `${page.id}|${workbenchPageLocationKey({ ...location, position: undefined }, resources)}`
    : page.id;
};

export const removePageStates = <State>(states: Readonly<Record<string, State>>, pageId: string) =>
  Object.fromEntries(Object.entries(states).filter(([key]) => key !== pageId && !key.startsWith(`${pageId}|`)));
