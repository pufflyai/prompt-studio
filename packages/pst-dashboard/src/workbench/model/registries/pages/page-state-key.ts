import type { PageLocation, ResourceRef } from "@pstdio/sdk/extensions";
import { pageResourceStorageKey } from "pst-api-contracts";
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

export const pageStateKey = (
  page: WorkbenchPageContribution,
  location: PageLocation | undefined,
  resources: WorkbenchPageResourceCodec,
) => pageStateOwnerKey(page, location?.resource, resources);

export const isPageStateOf = (pageId: string, key: string) => key === pageId || key.startsWith(`${pageId}|`);

export const removePageStates = <State>(states: Readonly<Record<string, State>>, pageId: string) =>
  Object.fromEntries(Object.entries(states).filter(([key]) => !isPageStateOf(pageId, key)));
