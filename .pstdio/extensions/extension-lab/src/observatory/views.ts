import { l10n, type RendererCallback } from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { webview } from "../definition";
import { filePresentation } from "../presentations";
import { examplesChanged } from "../state-events";
import { findTarget, readTargets, savePlan, setStatus } from "./commands";
import { renderNight, renderTarget } from "./content";
import { attributesOf, clockTime, filters, type TargetPlan, targetAttributes, targetStatuses } from "./data";
import { catalogueLayout, exposureLayout, logLayout, planLayout } from "./layouts";
import { openTarget, targetResource } from "./refs";

const refreshEvents = [examplesChanged];
const kinds = ["Nebula", "Galaxy", "Cluster"] as const;

const catalogue = defineComponentView({
  id: "observatory-catalogue",
  title: l10n("views.observatoryCatalogue", "Catalogue"),
  presentation: catalogueLayout,
  source: {
    refreshEvents,
    searchable: true,
    searchPlaceholder: l10n("observatory.search", "Find a target"),
    body: async (ctx, { filter, renderer }) => {
      const search = filter?.trim().toLowerCase() ?? "";
      const targets = (await readTargets(ctx)).filter((target) =>
        `${target.id} ${target.name} ${target.constellation}`.toLowerCase().includes(search),
      );
      return kinds.map((kind) => ({
        id: kind,
        label: kind,
        collapsible: false,
        nodes: targets
          .filter((target) => target.kind === kind)
          .map((target) => ({
            id: target.id,
            label: target.name,
            icon: "sparkle",
            selected: renderer.resource?.id === target.id,
            resource: targetResource(target, ctx),
            target: openTarget(target, ctx),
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
        .map((target) => `- **${target.name}**: ${target.frames} × ${target.exposure}s in ${target.filter}`);
      return {
        fileName: "night-report.md",
        editable: false,
        content: [`# Night report`, "", `${Math.round(minutes)} minutes of light so far.`, "", ...lines].join("\n"),
      };
    },
  },
});

const exposure = defineComponentView({
  id: "observatory-exposure",
  title: l10n("views.observatoryExposure", "Exposure"),
  presentation: exposureLayout,
  source: {
    refreshEvents,
    async query(ctx, { renderer }) {
      const target = await findTarget(ctx, renderer.resource?.id);
      if (!target) return { params: [] };
      return {
        params: [
          { id: "goal", type: "number", name: "Frames", defaultValue: 20, min: 1, max: 200, step: 1 },
          { id: "exposure", type: "number", name: "Seconds per frame", defaultValue: 120, min: 10, max: 600, step: 10 },
          {
            id: "filter",
            type: "selection",
            name: "Filter",
            defaultValue: filters[0],
            options: filters.map((name) => ({ id: name, name })),
          },
          { id: "highest", type: "readOnly", name: "Highest at", value: clockTime(target.transit) },
        ],
        values: { goal: target.goal, exposure: target.exposure, filter: target.filter },
      };
    },
    async onValueChange(ctx, { renderer, controlId, value }) {
      const id = renderer.resource?.id;
      if (!id) throw new Error("Open a target to change its exposure");
      await savePlan(ctx, { [id]: { [controlId]: value } as Partial<TargetPlan> });
    },
  },
});

/** Board cards and table rows open the same page. */
const activate: RendererCallback<{ row: { id: string } }, void> = async (ctx, { row }) => {
  const target = await findTarget(ctx, row.id);
  if (target) ctx.navigation.open(openTarget(target, ctx));
};
const plan = defineComponentView({
  id: "observatory-plan",
  title: l10n("views.observatoryPlan", "Plan"),
  presentation: planLayout,
  source: {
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
    refreshEvents,
    initialPageSize: 25,
    columns: [
      { id: "name", label: "Target" },
      { id: "kind", label: "Kind", groupable: true },
      { id: "constellation", label: "Constellation", groupable: true },
      { id: "status", label: "Status", groupable: true },
      { id: "filter", label: "Filter", groupable: true },
      { id: "frames", label: "Frames", type: "number" },
      { id: "minutes", label: "Minutes", type: "number" },
      { id: "highest", label: "Highest at" },
    ],
    query: async (ctx) => ({
      rows: (await readTargets(ctx)).map((target) => ({
        id: target.id,
        values: {
          name: target.name,
          kind: target.kind,
          constellation: target.constellation,
          status: target.status,
          filter: target.filter,
          frames: target.frames,
          minutes: Math.round((target.frames * target.exposure) / 60),
          highest: clockTime(target.transit),
        },
        resource: targetResource(target, ctx),
      })),
    }),
    onRowActivate: activate,
  },
});

const frame = { catalogue: catalogue.ref, notes: notes.ref };
export const planView = renderNight(plan, { ...frame, current: "plan" });
export const logView = renderNight(log, { ...frame, current: "log" });
export const skyView = renderNight(webview("observatory-sky", "Sky", ["commands.query"]), { ...frame, current: "sky" });
// Wrappers nest: the target view adds its own actions and exposure panel inside the shared frame.
export const targetView = renderNight(
  renderTarget(webview("observatory-target", "Target", ["commands.query"]), exposure.ref),
  frame,
);
export const observatoryViews = [planView, logView, skyView, targetView, catalogue, notes, exposure];
