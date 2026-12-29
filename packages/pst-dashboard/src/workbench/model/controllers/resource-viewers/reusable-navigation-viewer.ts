import type { WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import type { PlacementIdentity } from "../../registries/layout/placement-identity";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import type { NavigationTargetPage, NavigationTargetPanel } from "../../registries/navigation/navigation-registry";
import type { WorkbenchPageRegistryStoreState } from "../../registries/pages/page-registry";
import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import type { WorkbenchCore } from "../../workbench-core-types";
import { requirePanelOpen } from "../shell/panel-open-policy";
import { resourceViewerBinding, viewerResourceKey } from "./displayed-viewers";

type State = WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>;
const targetBinding = (core: WorkbenchCore, target: NavigationTargetPanel, state: State) => {
  const ref = target.panel;
  if (ref.kind === "placement") {
    const placement = core.modePlacements.getPlacement(ref);
    return placement && placement.modeId === state.activeModeId && placement.item.kind === "binding"
      ? placement.item.binding
      : undefined;
  }
  const placement = core.shellPlacements.getPlacement(ref.id);
  return placement?.item.kind === "binding" ? placement.item.binding : undefined;
};
const actualRegion = (core: WorkbenchCore, identity: PlacementIdentity) =>
  Object.values(core.layout.getLayout().regions).find((region) =>
    region.widgets.some(
      (widget) =>
        widget.placementIdentity && placementIdentityKey(widget.placementIdentity) === placementIdentityKey(identity),
    ),
  )?.id;

/** Reuse only viewers surviving the proposed layout; history never reserves a resource. */
export const reusableNavigationViewer = (
  core: WorkbenchCore,
  target: NavigationTargetPage | NavigationTargetPanel,
  state: State,
  allowReuse = true,
) => {
  if (!allowReuse || !target.resource || target.kind === "page") return undefined;
  const binding = targetBinding(core, target, state);
  if (!binding) return undefined;
  if (!resourceMatchesConstraint(binding, target.resource))
    throw new Error("Viewer does not accept this resource kind");
  const key = core.pages.resourceReferenceKey(target.resource, binding);
  const match = state.placements.find(
    (placement) =>
      placement.value.resource &&
      resourceViewerBinding(core, placement.identity)?.kind === "binding" &&
      viewerResourceKey(core, placement.value.resource, placement.identity) === key,
  );
  if (!match) return undefined;
  const panel = target.panel;
  const sameOwner =
    panel.kind === "placement"
      ? match.identity.kind === "mode" && core.modePlacements.getPlacement(panel)?.id === match.identity.placementId
      : match.identity.kind === "shell" && panel.id === match.identity.placementId;
  if (!sameOwner) return undefined;
  const region = target.region ?? actualRegion(core, match.identity) ?? match.region;
  requirePanelOpen(core, region, {
    identity: match.identity,
    requestedRegion: target.region,
    proposed: state,
    modeId: state.activeModeId,
  });
  return { identity: match.identity, region };
};
