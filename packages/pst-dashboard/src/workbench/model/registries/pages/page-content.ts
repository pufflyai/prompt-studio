import { contributionRefId, type PageLocation } from "@pstdio/sdk/extensions";
import type { PlacementIdentity } from "../layout/placement-identity";
import type { WorkbenchPageRegistry } from "./page-registry";
import { getWorkbenchPageRegistryInternals } from "./page-registry-internals";
import type {
  WorkbenchPageContentState,
  WorkbenchPageContribution,
  WorkbenchPagePlacementInput,
  WorkbenchPageRegistryStoreState,
} from "./page-registry-types";

export const canOpenPageWithoutResource = (page: WorkbenchPageContribution) => !page.resource || Boolean(page.empty);

export const isPageContent = (page: WorkbenchPageContribution | undefined, identity: PlacementIdentity | undefined) =>
  identity?.kind === "page" && identity.pageId === page?.id;

export const pageContentIdentity = (pageId: string, instanceKey: string): PlacementIdentity => ({
  kind: "page",
  pageId,
  instanceKey,
});

export const pageContentPlacement = <Value>(input: {
  page: WorkbenchPageContribution;
  content: WorkbenchPageContentState;
  pageOwnerLocation?: PageLocation;
  resolvePagePlacement(value: WorkbenchPagePlacementInput): Value;
}) => {
  const { page, content, pageOwnerLocation } = input;
  const identity = pageContentIdentity(page.id, content.instanceKey);
  return {
    identity,
    region: "main" as const,
    order: 0,
    value: input.resolvePagePlacement({
      ...content,
      identity,
      page,
      pageOwnerLocation,
      viewId: contributionRefId(page.view!),
    }),
  };
};

export const resolvePageContent = <Value>(state: WorkbenchPageRegistryStoreState<Value>) =>
  state.placements.find(({ identity }) => identity.kind === "page")?.value;

/** Page content owns Main's view menus outside the tab layout, including during a page transition. */
export const pageContentOwners = <Value>(registry: WorkbenchPageRegistry<Value>) => {
  const content = resolvePageContent(getWorkbenchPageRegistryInternals(registry).getPublishingState());
  return content ? [content] : [];
};
