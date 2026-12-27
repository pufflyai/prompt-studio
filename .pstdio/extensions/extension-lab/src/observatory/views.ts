import { l10n, type RendererCallback } from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { webview } from "../definition";
import { filePresentation } from "../presentations";
import { examplesChanged } from "../state-events";
import { findTarget, readTargets, savePlan, setStatus } from "./commands";
import { renderNight, renderTarget } from "./content";
import {
  attributesOf,
  clockTime,
  filterLabels,
  filters,
  type PlannedTarget,
  statusAttribute,
  statusLabel,
  type TargetPlan,
  targetAttributes,
  targetStatuses,
  visibleHours,
} from "./data";
import { catalogueLayout, exposureLayout, logLayout, planLayout } from "./layouts";
import { observatoryPages, showTarget, targetResource } from "./refs";
import { highestHour } from "./sky";

const refreshEvents = [examplesChanged];
const kinds = ["Nebula", "Galaxy", "Cluster"] as const;
const kindLabels = { Nebula: "Nebulas", Galaxy: "Galaxies", Cluster: "Star clusters" };
/** The sky view, the list and the camera settings share one page parameter. Without it, they follow the telescope. */
const selectedTarget = (targets: PlannedTarget[], selection: unknown) =>
  targets.find(({ id }) => id === selection) ?? targets.find(({ status }) => status === "imaging") ?? targets[0]!;

const pages = [
  { id: "tonight", label: "Sky", icon: "moon-star" },
  { id: "plan", label: "Plan", icon: "columns-3" },
  { id: "log", label: "Log", icon: "table" },
] as const;

/** The sidebar of every page: the pages, then the objects. A search leaves the pages in place. */
const catalogue = defineComponentView({
  id: "observatory-catalogue",
  title: l10n("views.observatoryCatalogue", "Objects"),
  presentation: catalogueLayout,
  source: {
    refreshEvents,
    searchable: true,
    searchPlaceholder: l10n("observatory.search", "Find an object"),
    header: () => [
      {
        id: "pages",
        collapsible: false,
        nodes: pages.map(({ id, label, icon }) => ({
          id,
          label,
          icon,
          target: { kind: "page" as const, page: observatoryPages[id] },
        })),
      },
    ],
    body: async (ctx, { filter, renderer }) => {
      const search = filter?.trim().toLowerCase() ?? "";
      const all = await readTargets(ctx);
      const selected = selectedTarget(all, renderer.pageParams?.selection);
      const targets = all.filter((target) =>
        `${target.id} ${target.name} ${target.constellation}`.toLowerCase().includes(search),
      );
      return kinds.map((kind) => ({
        id: kind,
        label: kindLabels[kind],
        collapsible: false,
        nodes: targets
          .filter((target) => target.kind === kind)
          .map((target) => ({
            id: target.id,
            label: target.name,
            icon: statusAttribute.type.options.find(({ value }) => value === target.status)!.icon,
            selected: target === selected,
            tags: target.frames ? [{ id: "photos", label: `${target.frames}/${target.goal}` }] : [],
            resource: targetResource(target, ctx),
            target: showTarget(target.id),
          })),
      }));
    },
  },
});

const notes = defineComponentView({
  id: "observatory-notes",
  title: l10n("views.observatoryNotes", "Night report"),
  presentation: filePresentation,
  source: {
    refreshEvents,
    async load(ctx) {
      const targets = await readTargets(ctx);
      const minutes = targets.reduce((total, target) => total + (target.frames * target.exposure) / 60, 0);
      const lines = targets
        .filter((target) => target.frames)
        .map(
          (target) =>
            `- **${target.name}**: ${target.frames} photos of ${target.exposure} seconds each, ${filterLabels[target.filter].toLowerCase()}`,
        );
      return {
        fileName: "night-report.md",
        editable: false,
        content: [
          `# Night report`,
          "",
          `The camera has collected light for ${Math.round(minutes)} minutes so far.`,
          "",
          ...lines,
        ].join("\n"),
      };
    },
  },
});

// The ID names the target, so an edit that arrives after the selection moved still reaches the right one.
const separator = "|";
const camera = defineComponentView({
  id: "observatory-camera",
  title: l10n("views.observatoryCamera", "Camera"),
  icon: "camera",
  presentation: exposureLayout,
  source: {
    density: "compact",
    refreshEvents,
    async query(ctx, { renderer }) {
      const target = selectedTarget(await readTargets(ctx), renderer.pageParams?.selection);
      const { from, to } = visibleHours(target);
      const controlId = (property: string) => `${target.id}${separator}${property}`;
      return {
        groups: [
          {
            id: "camera",
            title: "Camera",
            params: [
              { id: controlId("goal"), type: "number", name: "Photos", defaultValue: 20, min: 1, max: 200, step: 1 },
              {
                id: controlId("exposure"),
                type: "number",
                name: "Seconds each",
                defaultValue: 120,
                min: 10,
                max: 600,
                step: 10,
              },
              {
                id: controlId("filter"),
                type: "selection",
                name: "Filter",
                defaultValue: filters[0],
                options: filters.map((id) => ({ id, name: filterLabels[id] })),
              },
            ],
          },
          {
            id: "tonight",
            title: "Tonight",
            params: [
              { id: controlId("status"), type: "readOnly", name: "Status", value: statusLabel(target.status) },
              {
                id: controlId("high"),
                type: "readOnly",
                name: "High enough",
                value: `${clockTime(from)}–${clockTime(to)}`,
              },
              { id: controlId("best"), type: "readOnly", name: "Highest", value: clockTime(highestHour(target)) },
              {
                id: controlId("light"),
                type: "readOnly",
                name: "Light collected",
                value: `${Math.round((target.frames * target.exposure) / 60)} min`,
              },
            ],
          },
        ],
        values: {
          [controlId("goal")]: target.goal,
          [controlId("exposure")]: target.exposure,
          [controlId("filter")]: target.filter,
        },
      };
    },
    async onValueChange(ctx, { controlId, value }) {
      const [id, property] = controlId.split(separator);
      if (!id || !property || !(await findTarget(ctx, id))) throw new Error("This object is no longer available");
      await savePlan(ctx, { [id]: { [property]: value } as Partial<TargetPlan> });
    },
  },
});

/** Board cards and table rows turn the telescope to their object. */
const activate: RendererCallback<{ row: { id: string } }, void> = async (ctx, { row }) => {
  const target = await findTarget(ctx, row.id);
  if (target) ctx.navigation.open(showTarget(target.id));
};
const plan = defineComponentView({
  id: "observatory-plan",
  title: l10n("views.observatoryPlan", "Plan"),
  presentation: planLayout,
  source: {
    views: { kind: "view" },
    refreshEvents,
    attributes: targetAttributes,
    defaultSettings: {
      viewMode: "board",
      columnGrouping: "status",
      rowGrouping: "none",
      displayProperties: ["highest", "frames"],
    },
    query: async (ctx) => ({
      rows: (await readTargets(ctx)).map((target) => ({
        id: target.id,
        title: target.name,
        attributes: attributesOf(target),
        resource: targetResource(target, ctx),
      })),
    }),
    onRowActivate: activate,
    async onAttributeChange(ctx, { rowId, attributeId, value }) {
      const status = targetStatuses.find((item) => item === value);
      if (attributeId !== "status" || !status) throw new Error("Unknown status");
      await setStatus(ctx, rowId, status);
    },
  },
});

const log = defineComponentView({
  id: "observatory-log",
  title: l10n("views.observatoryLog", "Log"),
  presentation: logLayout,
  source: {
    views: { kind: "view" },
    refreshEvents,
    initialPageSize: 25,
    columns: [
      { id: "name", label: "Object" },
      { id: "kind", label: "Type", groupable: true },
      { id: "constellation", label: "Constellation", groupable: true },
      { id: "status", label: "Status", groupable: true },
      { id: "filter", label: "Filter", groupable: true },
      { id: "frames", label: "Photos", type: "number" },
      { id: "minutes", label: "Minutes of light", type: "number" },
      { id: "highest", label: "Best time" },
    ],
    query: async (ctx) => ({
      rows: (await readTargets(ctx)).map((target) => ({
        id: target.id,
        values: {
          name: target.name,
          kind: target.kind,
          constellation: target.constellation,
          status: statusLabel(target.status),
          filter: filterLabels[target.filter],
          frames: target.frames,
          minutes: Math.round((target.frames * target.exposure) / 60),
          highest: clockTime(highestHour(target)),
        },
        resource: targetResource(target, ctx),
      })),
    }),
    onRowActivate: activate,
  },
});

export const tonightView = renderNight(webview("observatory-tonight", "Sky", ["commands.query"]), {
  left: catalogue.ref,
  right: camera.ref,
});
export const planView = renderNight(renderTarget(plan), { left: catalogue.ref });
export const logView = renderNight(log, { left: catalogue.ref, right: notes.ref });
export const observatoryViews = [tonightView, planView, logView, catalogue, notes, camera];
