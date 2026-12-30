import type { NavigationTargetPage } from "@pstdio/sdk/extensions";
import type { WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import type { NavigationTargetPanel } from "../../registries/navigation/navigation-registry";
import { resolvePageContent } from "../../registries/pages/page-content";
import type { WorkbenchPageRegistryStoreState } from "../../registries/pages/page-registry";
import { getWorkbenchPageRegistryInternals } from "../../registries/pages/page-registry-internals";
import type { OwnedPlacementState } from "../../registries/placements/owned-placement-lifecycle";
import { getOwnedPlacementPreparation } from "../../registries/placements/owned-placement-preparation";
import type { WorkbenchCore } from "../../workbench-core-types";
import { getPageLocationPreparation } from "../page-location/page-location-preparation";
import { pageLocationTarget } from "../page-location/page-location-target";
import { portablePagePanel } from "../page-runtime/portable-page-panel";
import { viewerTargetBinding } from "../resource-viewers/viewer-target-binding";
import { preparePageNavigation } from "./page-navigation-preparation";

const fallbackTarget = (core: WorkbenchCore, state: WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>) => {
  const locations = getPageLocationPreparation(core.pageLocations);
  const source = state.pages[state.activePageId ?? ""];
  try {
    const fallback = locations.defaultTarget();
    if (state.pages[fallback.pageId]?.modeId === state.activeModeId && fallback.pageId !== source?.id)
      return pageLocationTarget(fallback.location);
  } catch {
    /* A mode can remain usable while its configured default is unavailable. */
  }
  let parent = source?.parentId;
  while (parent) {
    const page = state.pages[parent];
    if (!page || page.modeId !== state.activeModeId) break;
    if (!page.resource) {
      const resolved = locations.resolve({ kind: "page", page: page.ref });
      if (resolved.pageId !== source?.id) return pageLocationTarget(resolved.location);
    }
    parent = page.parentId;
  }
};

export const planMainDeparture = (
  core: WorkbenchCore,
  target: NavigationTargetPage | NavigationTargetPanel,
  state: WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>,
) => {
  const source = resolvePageContent(state);
  if (!source || target.kind !== "panel") return;
  const page = state.pages[state.activePageId!];
  const portable = page && portablePagePanel(page, core.modePlacements);
  const sameResource =
    source.resource &&
    target.resource &&
    core.pages.resourceReferenceKey(source.resource, page?.resource) ===
      core.pages.resourceReferenceKey(target.resource, viewerTargetBinding(core, target, state));
  const staticPage =
    !source.resource &&
    !target.resource &&
    target.panel.kind === "placement" &&
    target.panel.id === portable?.id &&
    target.panel.extensionId === portable.extensionId;
  if (!sameResource && !staticPage) return;
  return { source, target: fallbackTarget(core, state) };
};

export const prepareMainDeparture = (
  core: WorkbenchCore,
  target: NavigationTargetPage | NavigationTargetPanel,
  page: WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>,
  mode: OwnedPlacementState,
  shell: OwnedPlacementState,
) => {
  const departure = planMainDeparture(core, target, page);
  if (!departure) return { page, mode, shell };
  if (departure.target) {
    const prepared = preparePageNavigation(core, departure.target, page, mode, shell);
    return { page: prepared.state, mode: prepared.mode, shell: prepared.shell, source: departure.source };
  }
  const state = getWorkbenchPageRegistryInternals(core.pages).prepare.compose(
    page,
    { ...page, activePageId: undefined, location: undefined, activate: [], action: "departMainPage" },
    {
      mode: getOwnedPlacementPreparation(core.modePlacements).resolve(page.activeModeId, mode),
      shell: getOwnedPlacementPreparation(core.shellPlacements).resolve(undefined, shell),
    },
  );
  return { page: state, mode, shell, source: departure.source };
};
