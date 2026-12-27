import type { KanbanRendererAttributeDescriptor } from "@pstdio/sdk/extensions";
import { highestHour, horizontal, hoursAbove, nightHours, type SkyPoint } from "./sky";

export const targetStatuses = ["queued", "imaging", "captured", "skipped"] as const;
export type TargetStatus = (typeof targetStatuses)[number];
/** Saved names stay the ones astronomers use; the labels say what each filter lets through. */
export const filters = ["RGB", "Luminance", "Hydrogen-alpha", "Oxygen III"] as const;
export const filterLabels: Record<(typeof filters)[number], string> = {
  RGB: "Full colour",
  Luminance: "All light",
  "Hydrogen-alpha": "Red gas only",
  "Oxygen III": "Green gas only",
};

/** What the sky decides. These values never change. */
export interface SkyTarget extends SkyPoint {
  id: string;
  name: string;
  kind: "Nebula" | "Galaxy" | "Cluster";
  constellation: string;
  /** One sentence for someone who has never heard of it. */
  about: string;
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
  {
    id: "ngc7000",
    name: "North America Nebula",
    kind: "Nebula",
    constellation: "Cygnus",
    about: "A cloud of glowing red gas shaped like the continent.",
    ra: 20.98,
    dec: 44.3,
  },
  {
    id: "m31",
    name: "Andromeda Galaxy",
    kind: "Galaxy",
    constellation: "Andromeda",
    about: "The nearest large galaxy to ours, 2.5 million light-years away.",
    ra: 0.712,
    dec: 41.27,
  },
  {
    id: "m45",
    name: "Pleiades",
    kind: "Cluster",
    constellation: "Taurus",
    about: "Young blue stars you can see without a telescope.",
    ra: 3.79,
    dec: 24.12,
  },
  {
    id: "m42",
    name: "Orion Nebula",
    kind: "Nebula",
    constellation: "Orion",
    about: "A bright cloud where new stars are forming.",
    ra: 5.588,
    dec: -5.39,
  },
  {
    id: "b33",
    name: "Horsehead Nebula",
    kind: "Nebula",
    constellation: "Orion",
    about: "Dark dust in front of red gas, in the shape of a horse's head.",
    ra: 5.683,
    dec: -2.46,
  },
  {
    id: "m81",
    name: "Bode's Galaxy",
    kind: "Galaxy",
    constellation: "Ursa Major",
    about: "A spiral galaxy near the Big Dipper.",
    ra: 9.926,
    dec: 69.07,
  },
  {
    id: "m51",
    name: "Whirlpool Galaxy",
    kind: "Galaxy",
    constellation: "Canes Venatici",
    about: "A spiral galaxy pulling on its smaller neighbour.",
    ra: 13.498,
    dec: 47.2,
  },
  {
    id: "m13",
    name: "Hercules Cluster",
    kind: "Cluster",
    constellation: "Hercules",
    about: "Several hundred thousand old stars packed into a ball.",
    ra: 16.695,
    dec: 36.46,
  },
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

/** Lower than this, the air near the horizon blurs every photo. */
export const usableAltitude = 30;
/** The hours when the target is high enough to photograph, cut to tonight. */
export const visibleHours = (target: SkyTarget) => hoursAbove(target, usableAltitude) ?? { from: 0, to: nightHours };
/** What to say about a target at one moment of the night. */
export const skyStatus = (target: SkyTarget, hour: number) => {
  const { altitude } = horizontal(target, hour);
  if (altitude >= usableAltitude) return `High enough until ${clockTime(visibleHours(target).to)}`;
  const { from } = visibleHours(target);
  if (hour < from) return `Too low until ${clockTime(from)}`;
  return "Too low for the rest of the night";
};
/** The demo's clock: time passes as the current target collects photos. */
export const hourNow = (targets: PlannedTarget[]) => {
  const current = targets.find((target) => target.status === "imaging");
  if (!current) return undefined;
  const { from, to } = visibleHours(current);
  return from + (to - from) * Math.min(1, current.frames / current.goal);
};
export const photoCount = (target: TargetPlan) => `${target.frames} of ${target.goal} photos`;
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
      { value: "queued", label: "Waiting", color: "gray", icon: "circle" },
      { value: "imaging", label: "Photographing", color: "blue", icon: "aperture" },
      { value: "captured", label: "Done", color: "green", icon: "circle-check" },
      { value: "skipped", label: "Skipped", color: "orange", icon: "cloud" },
    ],
  },
  filterable: true,
  groupable: true,
  sortable: true,
  editable: true,
} satisfies KanbanRendererAttributeDescriptor;
export const statusLabel = (status: TargetStatus) =>
  statusAttribute.type.options.find(({ value }) => value === status)!.label;
export const targetAttributes = [
  { id: "id", label: "Catalogue number", type: { kind: "string" }, displayable: true },
  statusAttribute,
  {
    id: "kind",
    label: "Type",
    type: { kind: "enum", options: ["Nebula", "Galaxy", "Cluster"].map((value) => ({ value, label: value })) },
    filterable: true,
    groupable: true,
    displayable: true,
  },
  { id: "frames", label: "Photos", type: { kind: "string" }, displayable: true },
  { id: "highest", label: "Best time", type: { kind: "string" }, displayable: true, sortable: true },
] satisfies KanbanRendererAttributeDescriptor[];

export const attributesOf = (target: PlannedTarget) => ({
  id: target.id.toUpperCase(),
  status: target.status,
  kind: target.kind,
  frames: photoCount(target),
  highest: `Best at ${clockTime(highestHour(target))}`,
});
