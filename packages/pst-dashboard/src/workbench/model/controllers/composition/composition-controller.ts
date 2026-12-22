import type {
  RegisteredWidgetContribution,
  WorkbenchLayout,
  WorkbenchPanelRegion,
  WorkbenchWidgetPlacement,
} from "../../registries/layout/layout-model";
import { getActiveLocationPlacement } from "../../registries/layout/layout-operations";
import { isWorkbenchPanelPlacementVisible } from "../../registries/layout/panel-widget-eligibility";
import {
  isWorkbenchModePanelAvailable,
  type WorkbenchModeAddablePanel,
  type WorkbenchModeContribution,
} from "../../registries/modes/mode-registry";
import type { ResourceRef } from "../../registries/resources/resource-registry";
import { allowedPanelAddRegions } from "./panel-destinations";
export interface WorkbenchCompositionAddablePanel extends WorkbenchModeAddablePanel {
  contribution: RegisteredWidgetContribution;
  open?(resource?: ResourceRef): void | Promise<void>;
  openResource?(resource: ResourceRef): Promise<void>;
}
export interface WorkbenchCompositionRegionPanels {
  open: readonly WorkbenchWidgetPlacement[];
  addable: readonly WorkbenchCompositionAddablePanel[];
  closable: readonly string[];
}
export interface WorkbenchCompositionController {
  panelsFor(region: WorkbenchPanelRegion): WorkbenchCompositionRegionPanels;
}
interface CreateWorkbenchCompositionControllerInput {
  acceptsTabs?(region: WorkbenchPanelRegion): boolean;
  getActiveMode(): WorkbenchModeContribution | undefined;
  getLayout(): WorkbenchLayout;
  getResource(): ResourceRef | undefined;
  listWidgets(): RegisteredWidgetContribution[];
  listOwnedAddablePanels?(input: {
    layout: WorkbenchLayout;
    mode: WorkbenchModeContribution | undefined;
    region: WorkbenchPanelRegion;
    resource: ResourceRef | undefined;
  }): { panels: readonly WorkbenchCompositionAddablePanel[]; pageTabsOnly: boolean };
}
const isOpenSingleton = (widget: RegisteredWidgetContribution, placements: readonly WorkbenchWidgetPlacement[]) => {
  if (!widget.singleton) return false;
  return placements.some((placement) => placement.contributionId === widget.id);
};
const hasAddAction = (widget: RegisteredWidgetContribution) =>
  Boolean(widget.openCommand || (!widget.resourceKinds?.length && !widget.canOpen));
const addModePanels = (input: {
  addable: Map<string, WorkbenchCompositionAddablePanel>;
  mode: WorkbenchModeContribution | undefined;
  modePanels: readonly WorkbenchModeAddablePanel[];
  layout: WorkbenchLayout;
  placements: readonly WorkbenchWidgetPlacement[];
  region: WorkbenchPanelRegion;
  resource: ResourceRef | undefined;
  widgets: readonly RegisteredWidgetContribution[];
}) => {
  for (const panel of input.modePanels) {
    if (!["main", "side", "secondary"].includes(panel.region)) continue;
    if (!allowedPanelAddRegions(input.mode, panel.allowedRegions).includes(input.region)) continue;
    const contribution = input.widgets.find((widget) => widget.id === panel.panelId);
    if (!contribution || !hasAddAction(contribution) || isOpenSingleton(contribution, input.placements)) continue;
    input.addable.set(panel.panelId, { ...panel, region: input.region, contribution });
  }
};
const addRegisteredPanels = (input: {
  addable: Map<string, WorkbenchCompositionAddablePanel>;
  mode: WorkbenchModeContribution | undefined;
  modePanels: readonly WorkbenchModeAddablePanel[];
  location: WorkbenchWidgetPlacement | undefined;
  placements: readonly WorkbenchWidgetPlacement[];
  region: WorkbenchPanelRegion;
  resource: ResourceRef | undefined;
  widgets: readonly RegisteredWidgetContribution[];
}) => {
  for (const contribution of input.widgets) {
    if (!hasAddAction(contribution)) continue;
    if (!contribution.eligibleLocations) continue;
    if (!["main", "side", "secondary"].includes(contribution.region)) continue;
    const policy = input.modePanels.find((panel) => panel.panelId === contribution.id);
    if (!allowedPanelAddRegions(input.mode, policy?.allowedRegions).includes(input.region)) continue;
    if (input.addable.has(contribution.id) || isOpenSingleton(contribution, input.placements)) continue;
    if (
      !isWorkbenchPanelPlacementVisible(contribution, input.resource, input.mode?.id, undefined, {
        location: input.location,
      })
    )
      continue;
    input.addable.set(contribution.id, { panelId: contribution.id, region: input.region, contribution });
  }
};
export const createWorkbenchCompositionController = (
  input: CreateWorkbenchCompositionControllerInput,
): WorkbenchCompositionController => ({
  panelsFor(region) {
    const layout = input.getLayout();
    const open = layout.regions[region]?.widgets ?? [];
    const resource = input.getResource();
    const location = getActiveLocationPlacement(layout);
    const mode = input.getActiveMode();
    if (
      !isWorkbenchModePanelAvailable(mode, region) ||
      mode?.regionSettings?.[region]?.acceptsTabs === false ||
      input.acceptsTabs?.(region) === false
    )
      return { open, addable: [], closable: [] };
    const owned = input.listOwnedAddablePanels?.({ layout, mode, region, resource });
    const addable = new Map<string, WorkbenchCompositionAddablePanel>();
    for (const panel of owned?.panels ?? []) addable.set(panel.panelId, panel);
    if (!owned?.pageTabsOnly) {
      const placements = Object.values(layout.regions).flatMap((panel) => panel.widgets);
      const widgets = input.listWidgets();
      const modePanels = mode?.listAddablePanels?.({ layout, resource }) ?? [];
      addModePanels({ addable, layout, mode, modePanels, placements, region, resource, widgets });
      addRegisteredPanels({ addable, location, mode, modePanels, placements, region, resource, widgets });
    }
    return {
      open,
      addable: [...addable.values()],
      closable: open.filter((placement) => placement.closable === true).map((placement) => placement.contributionId),
    };
  },
});
