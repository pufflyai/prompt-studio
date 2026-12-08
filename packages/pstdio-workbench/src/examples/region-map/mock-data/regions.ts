import { getSurface, type ResourceRef, type WorkbenchRegion } from "pstdio-dashboard/workbench-source/model/index.ts";
export const regionResourceKind = "workbench-region";
export const regionLabels = {
  nav: "Nav (top chrome)",
  activity: "Activity bar",
  sidenav: "Sidenav",
  "main-header": "Main header region",
  "main-left-menu": "Main left menu",
  main: "Main editor region",
  "main-right-menu": "Main right menu",
  "main-bottom-menu": "Main bottom menu",
  "secondary-header": "Secondary header",
  "secondary-left-menu": "Secondary left menu",
  secondary: "Secondary panel",
  "secondary-right-menu": "Secondary right menu",
  "secondary-bottom-menu": "Secondary bottom menu",
  status: "Status bar",
  overlay: "Overlay layer",
  "side-header": "Side Panel header",
  "side-left-menu": "Side left menu",
  side: "Side Panel",
  "side-right-menu": "Side right menu",
  "side-bottom-menu": "Side bottom menu",
} as const satisfies Record<WorkbenchRegion, string>;
interface RegionResourceInput {
  id?: string;
  uri?: string;
  label?: string;
}
export const createRegionResource = (region: WorkbenchRegion, input: RegionResourceInput = {}): ResourceRef => ({
  type: regionResourceKind,
  id: input.id ?? region,
  label: input.label ?? regionLabels[region],
  icon: "SquareDashed",
  metadata: { region },
});
export const regionWidgetId = (region: WorkbenchRegion) => `region-map.${region}`;
// Describes a surface by its role in the resource-projected model, so the map reads as
// anchors / projections / chrome / transient rather than a flat list of regions. The
// per-panel header strips are shown as the header region of their content region.
export const describeSurface = (region: WorkbenchRegion): string => {
  if (region !== "nav" && region.endsWith("-header")) {
    return `header region of ${region.slice(0, -"-header".length)}`;
  }
  const surface = getSurface(region);
  if (surface.role === "anchor") {
    return surface.anchor === "primary"
      ? "anchor · primary"
      : `anchor · ${surface.anchor} (${surface.persistence}/${surface.candidates})`;
  }
  if (surface.role === "projection") {
    return `projection → ${surface.reads.join(" + ")}${surface.navigator ? " · navigator" : ""}`;
  }
  return surface.role;
};
