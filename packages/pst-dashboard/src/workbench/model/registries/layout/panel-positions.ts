export const panelPositions = {
  side: ["left", "right"],
  sidenav: ["left", "right"],
  main: ["top", "bottom"],
  secondary: ["top", "bottom"],
  activity: ["left", "right", "top", "bottom"],
} as const;

export type WorkbenchPositionedRegion = keyof typeof panelPositions;
export type WorkbenchPanelPosition = "left" | "right" | "top" | "bottom";
/** The panels that sit side by side. Main brings the Bottom panel along. */
export type WorkbenchColumn = "sidenav" | "main" | "side";
export interface WorkbenchArrangement {
  /** Which side of Main each panel is on. */
  side: "left" | "right";
  sidenav: "left" | "right";
  /** The panel farther from Main when both are on the same side of it. */
  outer: "sidenav" | "side";
  secondary: "top" | "bottom";
  activity: WorkbenchPanelPosition;
}
export const defaultArrangement: WorkbenchArrangement = {
  side: "right",
  sidenav: "left",
  outer: "sidenav",
  secondary: "bottom",
  activity: "left",
};

export const resolvePanelPosition = (arrangement: WorkbenchArrangement, region: WorkbenchPositionedRegion) => {
  if (region === "main") return arrangement.secondary === "top" ? "bottom" : "top";
  return arrangement[region];
};

/** The columns from left to right. */
export const resolveColumns = (arrangement: WorkbenchArrangement): WorkbenchColumn[] => {
  const inward = arrangement.outer === "side" ? (["side", "sidenav"] as const) : (["sidenav", "side"] as const);
  return [
    ...inward.filter((region) => arrangement[region] === "left"),
    "main",
    ...inward.filter((region) => arrangement[region] === "right").reverse(),
  ];
};

export const arrangeColumns = (columns: WorkbenchColumn[]) => {
  const main = columns.indexOf("main");
  const sidenav = columns.indexOf("sidenav") - main;
  const side = columns.indexOf("side") - main;
  const sideOutside = Math.sign(side) === Math.sign(sidenav) && Math.abs(side) > Math.abs(sidenav);
  return {
    sidenav: sidenav < 0 ? "left" : "right",
    side: side < 0 ? "left" : "right",
    outer: sideOutside ? "side" : "sidenav",
  } satisfies Partial<WorkbenchArrangement>;
};

const supportedPosition = <T extends string>(value: T | undefined, allowed: readonly T[], fallback: T) =>
  value && allowed.includes(value) ? value : fallback;

export const resolveArrangement = (saved?: Partial<WorkbenchArrangement>) => ({
  side: supportedPosition(saved?.side, panelPositions.side, defaultArrangement.side),
  sidenav: supportedPosition(saved?.sidenav, panelPositions.sidenav, defaultArrangement.sidenav),
  outer: supportedPosition(saved?.outer, ["sidenav", "side"], defaultArrangement.outer),
  secondary: supportedPosition(saved?.secondary, panelPositions.secondary, defaultArrangement.secondary),
  activity: supportedPosition(saved?.activity, panelPositions.activity, defaultArrangement.activity),
});
