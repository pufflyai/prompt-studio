import type { NavigationTarget } from "@pstdio/sdk/extensions";
import { contributionRefId } from "@pstdio/sdk/extensions";
import { workbenchText } from "@/workbench/model/shared/localization";
import type {
  WorkbenchLayout,
  WorkbenchPanelRegion,
  WorkbenchWidgetPlacement,
} from "../../registries/layout/layout-model";
import type { PlacementIdentity } from "../../registries/layout/placement-identity";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import type {
  NavigationTargetPanel,
  NavigationTarget as WorkbenchNavigationTarget,
} from "../../registries/navigation/navigation-registry";
import type { WorkbenchOwnedPlacementItem } from "../../registries/placements/owned-placement-lifecycle";
import { shellPlacementContributionId } from "../../registries/placements/shell-placement-registry";
import type { ResourceRef } from "../../registries/resources/resource-registry";
import { modePlacementContributionId } from "../../registries/views/view-placement";
import { runUserAction } from "../../shared/run-user-action";
import type { WorkbenchCore } from "../../workbench-core";
import type { WorkbenchCompositionAddablePanel } from "./composition-controller";
import { panelDestinations } from "./panel-destinations";

const ownsPlacement = (
  layout: WorkbenchLayout,
  matches: (identity: PlacementIdentity, placement: WorkbenchWidgetPlacement) => boolean,
) =>
  Object.values(layout.regions).some((region) =>
    region.widgets.some((placement) => placement.placementIdentity && matches(placement.placementIdentity, placement)),
  );
export const activateModePlacementInstance = (core: WorkbenchCore, identity: PlacementIdentity) => {
  const instance = Object.values(core.layout.getLayout().regions)
    .flatMap((region) => region.widgets)
    .find(
      (candidate) =>
        candidate.placementIdentity &&
        placementIdentityKey(candidate.placementIdentity) === placementIdentityKey(identity),
    );
  if (instance) {
    core.layout.activatePanel(instance.widgetId);
  }
};
interface AddablePanelInput {
  layout: WorkbenchLayout;
  modeId?: string;
  region: WorkbenchPanelRegion;
  resource?: ResourceRef;
}
type AddPanel = (
  panelId: string,
  open: WorkbenchCompositionAddablePanel["open"],
  item: WorkbenchOwnedPlacementItem,
  target: NavigationTargetPanel,
) => void;

const openPlacementAddTarget = async (
  core: WorkbenchCore,
  target: NavigationTarget,
  region: WorkbenchPanelRegion,
  resource?: ResourceRef,
) => {
  if (target.kind === "command") {
    await core.commands.executeCommand(contributionRefId(target.target.command), target.target.params, {
      source: "panel-add",
      region,
      ...(resource ? { resource } : {}),
    });
    return;
  }
  // Loading the extension has already turned a tab of a page into a section of it.
  const opening = target as Exclude<WorkbenchNavigationTarget, { kind: "command" }>;
  const inRegion = <Item extends { kind: string }>(item: Item) => (item.kind === "panel" ? { ...item, region } : item);
  await core.navigation.openTarget(
    opening.kind === "compound" ? { ...opening, targets: opening.targets.map(inRegion) } : inRegion(opening),
  );
};
const canAddItem = (core: WorkbenchCore, item: WorkbenchOwnedPlacementItem) => {
  if (item.kind !== "binding") return true;
  const target = item.binding.add;
  if (!target) return false;
  if (target.kind !== "command") return true;
  const id = contributionRefId(target.target.command);
  return Boolean(
    core.commands.getCommand(id) &&
      core.commands.isCommandVisible(id, target.target.params) &&
      core.commands.isCommandEnabled(id, target.target.params),
  );
};
const addShellPanels = (core: WorkbenchCore, input: AddablePanelInput, add: AddPanel) => {
  for (const placement of core.shellPlacements.listPlacements()) {
    if (!panelDestinations(core, shellPlacementContributionId(placement.id)).includes(input.region)) continue;
    const multiple = placement.item.kind === "binding";
    const isOpen = ownsPlacement(
      input.layout,
      (identity) => identity.kind === "shell" && identity.placementId === placement.id,
    );
    if ((!multiple && isOpen) || !canAddItem(core, placement.item)) continue;
    add(
      shellPlacementContributionId(placement.id),
      (resource) => {
        if (placement.item.kind === "binding" && placement.item.binding.add) {
          return openPlacementAddTarget(core, placement.item.binding.add, input.region, resource ?? input.resource);
        }
        const identity = core.shellPlacements.openPlacement({
          placementId: placement.id,
          region: input.region,
        });
        activateModePlacementInstance(core, identity);
      },
      placement.item,
      { kind: "panel", panel: { kind: "shell-placement", id: placement.id } },
    );
  }
};
const addModePanels = (core: WorkbenchCore, input: AddablePanelInput, add: AddPanel) => {
  const { region } = input;
  // Navigation opens a mode panel only in its own mode, so offer none before a mode is active.
  if (!input.modeId || region === "main") return;
  for (const placement of core.modePlacements.listPlacements(input.modeId)) {
    const addableIn = placement.addableIn ?? placement.movableTo;
    if (addableIn && !addableIn.includes(region)) continue;
    if (!panelDestinations(core, modePlacementContributionId(placement.id)).includes(region)) continue;
    const multiple = placement.item.kind === "binding";
    const isOpen = ownsPlacement(
      input.layout,
      (identity) => identity.kind === "mode" && identity.placementId === placement.id,
    );
    if ((!multiple && isOpen) || !canAddItem(core, placement.item)) continue;
    add(
      modePlacementContributionId(placement.id),
      (resource) => {
        if (placement.item.kind === "binding" && placement.item.binding.add) {
          return openPlacementAddTarget(core, placement.item.binding.add, region, resource ?? input.resource);
        }
        const identity = core.modePlacements.openPlacement({
          panel: placement.ref,
          region,
        });
        activateModePlacementInstance(core, identity);
      },
      placement.item,
      { kind: "panel", panel: placement.ref },
    );
  }
};
export const createOwnedAddablePanels = (core: WorkbenchCore, input: AddablePanelInput) => {
  const addable: WorkbenchCompositionAddablePanel[] = [];
  const add: AddPanel = (panelId, open, item, target) => {
    const contribution = core.layout.getWidget(panelId);
    const addTarget = item.kind === "binding" ? item.binding.add : undefined;
    const command =
      addTarget?.kind === "command"
        ? core.commands.getCommand(contributionRefId(addTarget.target.command))?.command
        : undefined;
    const openResource =
      item.kind === "binding"
        ? (resource: ResourceRef) =>
            runUserAction(core, workbenchText("openResource"), () =>
              core.navigation.openTarget({ ...target, region: input.region, resource, open: "pin" }),
            )
        : undefined;
    if (contribution)
      addable.push({
        panelId,
        region: input.region,
        contribution: command
          ? { ...contribution, title: command.label, icon: command.icon ?? contribution.icon }
          : contribution,
        open: (resource) => runUserAction(core, workbenchText("addPanel"), () => open?.(resource)),
        openResource,
      });
  };
  addShellPanels(core, input, add);
  addModePanels(core, input, add);
  return addable;
};
