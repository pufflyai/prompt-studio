import type { KanbanRendererAttributeDescriptor } from "@pstdio/sdk/extensions";

export const targetStatuses = ["queued", "imaging", "captured", "skipped"] as const;
export type TargetStatus = (typeof targetStatuses)[number];
export const filters = ["Luminance", "Hydrogen-alpha", "Oxygen III", "RGB"] as const;

/** What the sky decides. These values never change. */
export interface SkyTarget {
  id: string;
  name: string;
  kind: "Nebula" | "Galaxy" | "Cluster";
  constellation: string;
  /** Hours after 18:00 when the target is highest. */
  transit: number;
  peakAltitude: number;
}

/** What the observer decides, saved per target. */
export interface TargetPlan {
  status: TargetStatus;
  frames: number;
  goal: number;
  exposure: number;
  filter: (typeof filters)[number];
}

export const skyTargets: readonly SkyTarget[] = [
  { id: "m31", name: "Andromeda Galaxy", kind: "Galaxy", constellation: "Andromeda", transit: 1.5, peakAltitude: 79 },
  {
    id: "ngc7000",
    name: "North America Nebula",
    kind: "Nebula",
    constellation: "Cygnus",
    transit: 0.5,
    peakAltitude: 64,
  },
  { id: "m45", name: "Pleiades", kind: "Cluster", constellation: "Taurus", transit: 4.5, peakAltitude: 62 },
  { id: "m42", name: "Orion Nebula", kind: "Nebula", constellation: "Orion", transit: 6.2, peakAltitude: 33 },
  { id: "b33", name: "Horsehead Nebula", kind: "Nebula", constellation: "Orion", transit: 6.4, peakAltitude: 36 },
  { id: "m81", name: "Bode's Galaxy", kind: "Galaxy", constellation: "Ursa Major", transit: 10.5, peakAltitude: 71 },
  {
    id: "m51",
    name: "Whirlpool Galaxy",
    kind: "Galaxy",
    constellation: "Canes Venatici",
    transit: 12,
    peakAltitude: 68,
  },
  { id: "m13", name: "Hercules Cluster", kind: "Cluster", constellation: "Hercules", transit: 12.8, peakAltitude: 49 },
];

const plan = (
  status: TargetStatus,
  frames: number,
  goal: number,
  exposure: number,
  filter: TargetPlan["filter"],
): TargetPlan => ({ status, frames, goal, exposure, filter });

export const defaultPlans: Record<string, TargetPlan> = {
  m31: plan("captured", 40, 40, 180, "RGB"),
  ngc7000: plan("captured", 24, 24, 300, "Hydrogen-alpha"),
  m45: plan("imaging", 14, 30, 120, "RGB"),
  m42: plan("queued", 0, 36, 60, "RGB"),
  b33: plan("queued", 0, 20, 300, "Hydrogen-alpha"),
  m81: plan("queued", 0, 32, 240, "Luminance"),
  m51: plan("queued", 0, 32, 240, "Luminance"),
  m13: plan("skipped", 0, 18, 90, "RGB"),
};

export type PlannedTarget = SkyTarget & TargetPlan;
export const plannedTargets = (state: { plans: Record<string, TargetPlan> }): PlannedTarget[] =>
  skyTargets.map((target) => ({ ...target, ...state.plans[target.id]! }));

export const nightHours = 14;
/** Height above the horizon in degrees, on a simple arc around the target's highest point. */
export const altitudeAt = (target: SkyTarget, hour: number) =>
  Math.max(0, target.peakAltitude * Math.cos(((hour - target.transit) / 12) * Math.PI));
export const clockTime = (hour: number) => {
  const minutes = Math.round((18 + hour) * 60) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

export const statusAttribute = {
  id: "status",
  label: "Status",
  type: {
    kind: "enum",
    options: [
      { value: "queued", label: "Queued", color: "gray", icon: "circle" },
      { value: "imaging", label: "Imaging", color: "blue", icon: "aperture" },
      { value: "captured", label: "Captured", color: "green", icon: "circle-check" },
      { value: "skipped", label: "Skipped", color: "orange", icon: "cloud" },
    ],
  },
  filterable: true,
  groupable: true,
  sortable: true,
  editable: true,
} satisfies KanbanRendererAttributeDescriptor;
export const targetAttributes = [
  { id: "id", label: "Catalogue number", type: { kind: "string" }, displayable: true },
  statusAttribute,
  {
    id: "kind",
    label: "Kind",
    type: { kind: "enum", options: ["Nebula", "Galaxy", "Cluster"].map((value) => ({ value, label: value })) },
    filterable: true,
    groupable: true,
    displayable: true,
  },
  { id: "frames", label: "Frames", type: { kind: "string" }, displayable: true },
  { id: "highest", label: "Highest at", type: { kind: "string" }, displayable: true, sortable: true },
] satisfies KanbanRendererAttributeDescriptor[];

export const attributesOf = (target: PlannedTarget) => ({
  id: target.id.toUpperCase(),
  status: target.status,
  kind: target.kind,
  frames: `${target.frames} of ${target.goal} frames`,
  highest: clockTime(target.transit),
});
