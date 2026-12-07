import type { PageLocation, ResourceRef } from "@pstdio/sdk/extensions";
import { defaultPageResourceCodec } from "pstdio-api-contracts";
import { historicalContributionId } from "pstdio-api-contracts/extension-host";
import type { LayoutModel } from "../../registries/layout/layout-model-types";
import { carryWorkbenchRegionState } from "../../registries/layout/layout-scope";
import { createDefaultWorkbenchLayout, type WorkbenchLayout } from "../../registries/layout/layout-types";
import { pageSlots } from "../../registries/pages/page-main";
import type {
  WorkbenchPageContribution,
  WorkbenchPageRuntimeState,
  WorkbenchPageSlotInstance,
} from "../../registries/pages/page-registry-types";
import { pageResourceContextKey } from "../../registries/pages/page-resource-context";
import { SINGLE_RESOURCE_INSTANCE_KEY } from "../../registries/placements/placement-instance-key";
import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import type { createWorkbenchInput, WorkbenchPagePersistenceScopeInput } from "../../workbench-core-types";
import { workbenchPageLocationsEqual } from "../page-location/page-location-normalization";

// The layout already persists instance resources, retention, and selection. Rebuild
// the page owner's state from that cache instead of storing a second copy.
export const pageStateFromLayout = (
  page: WorkbenchPageContribution,
  layout: WorkbenchLayout,
  resource: ResourceRef | undefined,
): WorkbenchPageRuntimeState => {
  const placements = Object.values(layout.regions).flatMap((region) => region.widgets);
  const openStaticSlotIds: string[] = [];
  const resourceInstances: Record<string, WorkbenchPageSlotInstance[]> = {};
  let activePrimaryInstanceKey: string | undefined;
  for (const slot of pageSlots(page)) {
    const matching = placements.filter(
      (placement) =>
        placement.placementIdentity?.kind === "page" &&
        (placement.placementIdentity.pageId === page.id ||
          placement.placementIdentity.pageId ===
            historicalContributionId({ ...page.ref, extensionId: page.ref.extensionId ?? "pstdio" })) &&
        placement.placementIdentity.slotId === slot.id,
    );
    if (slot.item.kind === "view") {
      if (
        matching.some(
          (placement) => pageResourceContextKey(page, placement.resource) === pageResourceContextKey(page, resource),
        )
      )
        openStaticSlotIds.push(slot.id);
      continue;
    }
    const binding = slot.item.binding;
    const instances = matching.flatMap((placement) => {
      const identity = placement.placementIdentity;
      if (!identity || !placement.resource || !resourceMatchesConstraint(binding, placement.resource)) return [];
      return [
        {
          instanceKey:
            binding.cardinality === "one" && slot.role !== "primary"
              ? SINGLE_RESOURCE_INSTANCE_KEY
              : identity.instanceKey,
          resource: placement.resource,
          section: placement.section,
          position: placement.position,
          pageContext: placement.pageContext,
          ...(binding.cardinality === "many"
            ? { open: placement.tabRetention === "preview" ? ("preview" as const) : ("pin" as const) }
            : {}),
        },
      ];
    });
    resourceInstances[slot.id] = binding.cardinality === "one" ? instances.slice(-1) : instances;
    if (slot.role === "primary") {
      const active = matching.find((placement) => layout.activeLocationWidgetId === placement.widgetId);
      activePrimaryInstanceKey = active
        ? instances.find((instance) => instance.resource === active.resource)?.instanceKey
        : undefined;
    }
  }
  return { ownerResource: resource, openStaticSlotIds, resourceInstances, activePrimaryInstanceKey };
};

export const loadWorkbenchLocationLayout = (
  input: createWorkbenchInput,
  context: WorkbenchPagePersistenceScopeInput,
  liveLayout?: Pick<LayoutModel, "getLayout" | "getPersistenceScope">,
) => {
  const resolved = input.resolvePagePersistenceScope?.({
    ...context,
    currentScope: liveLayout?.getPersistenceScope() ?? context.currentScope,
  });
  const saved =
    input.persistence?.getSnapshot(resolved?.scope)?.layout ?? input.layoutPersistence?.getLayout(resolved?.scope);
  if (!liveLayout || !resolved?.carryRegions?.length) return saved;
  return carryWorkbenchRegionState(
    liveLayout.getLayout(),
    saved ?? createDefaultWorkbenchLayout(),
    resolved.carryRegions,
  );
};

export const createPageStateRestorer =
  (
    input: createWorkbenchInput,
    loadLayout: (
      context: WorkbenchPagePersistenceScopeInput,
      page: WorkbenchPageContribution,
    ) => WorkbenchLayout | undefined = (context) => loadWorkbenchLocationLayout(input, context),
    hasPageMain?: (context: WorkbenchPagePersistenceScopeInput, page: WorkbenchPageContribution) => boolean,
  ) =>
  (page: WorkbenchPageContribution, location: PageLocation, projectId: string) => {
    const context = { modeId: page.modeId, pageId: page.id, projectId, resource: location.resource };
    const layout = loadLayout(context, page);
    // Shared geometry contains an empty Main region even when this page has no
    // saved override. Only an actual Main snapshot can persist a closed tab.
    if (hasPageMain && !hasPageMain(context, page)) return undefined;
    const saved = input.pageLocationPersistence?.load(projectId)?.location;
    const restoresSavedLocation = workbenchPageLocationsEqual(saved, location, defaultPageResourceCodec, [page]);
    if (
      !layout ||
      (!hasPageMain &&
        !restoresSavedLocation &&
        !Object.values(layout.regions).some((region) =>
          region.widgets.some(
            (placement) =>
              placement.placementIdentity?.kind === "page" && placement.placementIdentity.pageId === page.id,
          ),
        ))
    )
      return undefined;
    return pageStateFromLayout(page, layout, location.resource);
  };
