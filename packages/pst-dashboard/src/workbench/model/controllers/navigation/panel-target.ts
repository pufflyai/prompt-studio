import type { NavigationTargetPage, NavigationTargetPanel } from "../../registries/navigation/navigation-registry";
import type { WorkbenchCore } from "../../workbench-core-types";

export const canOpenCorePanel = (core: WorkbenchCore, { panel }: NavigationTargetPanel) =>
  panel.kind === "shell-placement"
    ? Boolean(core.shellPlacements.getPlacement(panel.id))
    : Boolean(core.modePlacements.getPlacement(panel));

export const requireCorePanelTargets = (
  core: WorkbenchCore,
  targets: readonly (NavigationTargetPage | NavigationTargetPanel)[],
) => {
  for (const target of targets) {
    if (target.kind === "panel" && !canOpenCorePanel(core, target))
      throw new Error(`Cannot open navigation panel target: ${target.panel.id}`);
  }
};
