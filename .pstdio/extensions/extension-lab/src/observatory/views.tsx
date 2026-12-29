import { defineView, l10n, type RendererCallback } from "@pstdio/sdk/extensions";
import { Column, Controls, File, Include, Kanban, Row, Table, Tree } from "@pstdio/sdk/extensions/components";
import { webview } from "../definition";
import { examplesChanged } from "../state-events";
import { findTarget, readTargets, savePlan, setStatus } from "./commands";
import { nightFrame } from "./content";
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
const catalogue = defineView({
  id: "observatory-catalogue",
  title: l10n("views.observatoryCatalogue", "Objects"),
  body: {
    kind: "composed",
    render: () => (
      <Tree
        refreshEvents={refreshEvents}
        searchable
        searchPlaceholder={l10n("observatory.search", "Find an object")}
        header={() => [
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
        ]}
        body={async (ctx, { filter, renderer }) => {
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
        }}
      >
        {/* The search field stays under the list, close to the footer controls. */}
        <Tree.Header />
        <Tree.Navigation />
        <Tree.Notice />
        <Tree.Nodes />
        <Tree.Search />
        <Tree.Footer />
        <Tree.Dialogs />
      </Tree>
    ),
  },
});

const notes = defineView({
  id: "observatory-notes",
  title: l10n("views.observatoryNotes", "Night report"),
  body: {
    kind: "composed",
    render: () => (
      <File
        refreshEvents={refreshEvents}
        load={async (ctx) => {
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
        }}
      />
    ),
  },
});

// The ID names the target, so an edit that arrives after the selection moved still reaches the right one.
const separator = "|";
const camera = defineView({
  id: "observatory-camera",
  title: l10n("views.observatoryCamera", "Camera"),
  icon: "camera",
  body: {
    kind: "composed",
    render: () => (
      <Controls
        density="compact"
        refreshEvents={refreshEvents}
        query={async (ctx, { renderer }) => {
          const target = selectedTarget(await readTargets(ctx), renderer.pageParams?.selection);
          const { from, to } = visibleHours(target);
          const controlId = (property: string) => `${target.id}${separator}${property}`;
          return {
            groups: [
              {
                id: "camera",
                title: "Camera",
                params: [
                  {
                    id: controlId("goal"),
                    type: "number",
                    name: "Photos",
                    defaultValue: 20,
                    min: 1,
                    max: 200,
                    step: 1,
                  },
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
        }}
        onValueChange={async (ctx, { controlId, value }) => {
          const [id, property] = controlId.split(separator);
          if (!id || !property || !(await findTarget(ctx, id))) throw new Error("This object is no longer available");
          await savePlan(ctx, { [id]: { [property]: value } as Partial<TargetPlan> });
        }}
      >
        <Controls.Notice />
        <Controls.Fields />
        <Controls.Actions />
        <Controls.Footer />
      </Controls>
    ),
  },
});

/** Board cards and table rows turn the telescope to their object. */
const activate: RendererCallback<{ row: { id: string } }, void> = async (ctx, { row }) => {
  const target = await findTarget(ctx, row.id);
  if (target) ctx.navigation.open(showTarget(target.id));
};
export const planView = defineView({
  id: "observatory-plan",
  title: l10n("views.observatoryPlan", "Plan"),
  body: {
    kind: "composed",
    render: () => (
      <>
        <Kanban
          refreshEvents={refreshEvents}
          attributes={targetAttributes}
          defaultSettings={{
            viewMode: "board",
            columnGrouping: "status",
            rowGrouping: "none",
            displayProperties: ["highest", "frames"],
          }}
          query={async (ctx) => ({
            rows: (await readTargets(ctx)).map((target) => ({
              id: target.id,
              title: target.name,
              attributes: attributesOf(target),
              resource: targetResource(target, ctx),
            })),
          })}
          onRowActivate={activate}
          onAttributeChange={async (ctx, { rowId, attributeId, value }) => {
            const status = targetStatuses.find((item) => item === value);
            if (attributeId !== "status" || !status) throw new Error("Unknown status");
            await setStatus(ctx, rowId, status);
          }}
        >
          <Kanban.Toolbar />
          <Kanban.Content>
            {/* Cards read like an observing list: the name first, then the catalogue number beside the details. */}
            <Kanban.Card>
              <Column>
                <Kanban.Title />
                <Row>
                  <Kanban.Heading />
                  <Kanban.Properties />
                </Row>
              </Column>
            </Kanban.Card>
          </Kanban.Content>
          <Kanban.Dialog />
        </Kanban>
        {nightFrame({ left: catalogue })}
      </>
    ),
  },
});

export const logView = defineView({
  id: "observatory-log",
  title: l10n("views.observatoryLog", "Log"),
  body: {
    kind: "composed",
    render: () => (
      <>
        <Table
          refreshEvents={refreshEvents}
          initialPageSize={25}
          columns={[
            { id: "name", label: "Object" },
            { id: "kind", label: "Type", groupable: true },
            { id: "constellation", label: "Constellation", groupable: true },
            { id: "status", label: "Status", groupable: true },
            { id: "filter", label: "Filter", groupable: true },
            { id: "frames", label: "Photos", type: "number" },
            { id: "minutes", label: "Minutes of light", type: "number" },
            { id: "highest", label: "Best time" },
          ]}
          query={async (ctx) => ({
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
          })}
          onRowActivate={activate}
        >
          {/* Paging sits beside the filters, which leaves the whole height below for rows. */}
          <Row>
            <Table.Toolbar />
            <Table.Pagination />
          </Row>
          <Table.Content />
        </Table>
        {nightFrame({ left: catalogue, right: notes })}
      </>
    ),
  },
});

const sky = webview("observatory-tonight", "Sky", ["commands.query"]);
export const tonightView = defineView({
  ...sky,
  body: {
    kind: "composed",
    render: () => (
      <>
        <Include view={sky} />
        {nightFrame({ left: catalogue, right: camera })}
      </>
    ),
  },
});
export const observatoryViews = [tonightView, planView, logView, catalogue, notes, camera];
