import { expect, test } from "bun:test";
import { defineCommand, defineExtension, defineResourceKind, defineView } from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { workbenchExtensionMetadataSchema } from "pst-api-contracts";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import type { LoadedExtensionSource } from "../../runtime/loader";
import { normalizeExtensionSources } from "../../runtime/normalize";
import { createWorkbenchExtensionMetadata } from "./workbench-extension-metadata";

const source = (definition: LoadedExtensionSource["definition"]): LoadedExtensionSource => ({
  packagePath: "/fake/lab",
  sourcePath: "/fake/lab/extension.ts",
  sourceKind: "local_path",
  manifest: {
    id: "pstdio.lab",
    name: "lab",
    version: "1.0.0",
    publisher: "pstdio",
    main: "./extension.ts",
    enginesPstdio: `^${EXTENSION_API_VERSION}`,
  },
  definition,
});

test("native board composition survives registration without changing the source or view identity", () => {
  const presentation = {
    kind: "kanban" as const,
    layout: ["content", "toolbar", "dialog"],
    card: ["title", "properties", "heading"],
  };
  const query = async () => ({ rows: [] });
  const view = defineComponentView({
    id: "items",
    title: "Items",
    source: { query, queryMode: "paged", initialPageSize: 50 },
    presentation,
  });
  expect(view.ref).toEqual({ kind: "view", id: "items" });
  expect(view.body.query).toBe(query);
  const runtime = normalizeExtensionSources([source(defineExtension({ views: [view] }))]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(metadata.views[0]?.body).toMatchObject({ kind: "kanban", initialPageSize: 50 });
  expect(metadata.views[0]?.presentation).toEqual(presentation);
  presentation.layout.shift();
  presentation.card.pop();
  expect(metadata.views[0]?.presentation?.layout).toEqual(["content", "toolbar", "dialog"]);
  expect(
    workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime })).views[0]?.presentation?.card,
  ).toEqual(["title", "properties", "heading"]);
});

test("a raw board declaration cannot send duplicate or missing parts to the workbench", () => {
  const view = defineView({ id: "bad", title: "Bad", body: { kind: "kanban", query: () => ({ rows: [] }) } });
  const malformed = {
    ...view,
    presentation: {
      kind: "kanban" as const,
      layout: ["toolbar", "content", "dialog"],
      card: ["heading", "title", "title"],
    },
  };
  const runtime = normalizeExtensionSources([source(defineExtension({ views: [malformed] }))]);
  expect(runtime.diagnostics.length).toBeGreaterThan(0);
  expect(runtime.views).toHaveLength(0);
});

test("resource lists ignore board-only metadata from a raw declaration", () => {
  const view = defineView({ id: "list", title: "List", body: { kind: "resourceList", query: () => ({ rows: [] }) } });
  const list = { ...view, body: { ...view.body, layout: { card: "unexpected" } } };
  const runtime = normalizeExtensionSources([source(defineExtension({ views: [list] }))]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(metadata.views[0]?.body.kind).toBe("resourceList");
  expect(metadata.views[0]?.body).not.toHaveProperty("layout");
});

test("resource group context-menu targets retain their extension owner", () => {
  const details = defineCommand({ id: "details", title: "Device details", run: async () => undefined });
  const view = defineView({
    id: "devices",
    title: "Devices",
    body: {
      kind: "resourceList",
      attributes: [
        {
          id: "device",
          label: "Device",
          type: {
            kind: "enum",
            options: [
              {
                value: "local",
                label: "Local",
                contextMenuActions: [
                  {
                    id: "details",
                    label: "This device",
                    action: { kind: "command", target: { command: details.ref } },
                  },
                ],
              },
            ],
          },
        },
      ],
      query: async () => ({ rows: [] }),
    },
  });
  const runtime = normalizeExtensionSources([source(defineExtension({ commands: [details], views: [view] }))]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(metadata.views[0]?.body).toMatchObject({
    attributes: [
      {
        type: {
          options: [
            {
              contextMenuActions: [
                {
                  action: {
                    kind: "command",
                    target: { command: { kind: "command", id: "details", extensionId: "pstdio.lab" } },
                  },
                },
              ],
            },
          ],
        },
      },
    ],
  });
});

test.each(["dataTable", "kanban"] as const)("%s toolbar actions survive the public metadata round trip", (kind) => {
  const run = defineCommand({
    id: "run",
    title: "Run",
    params: { kind: { type: "text" }, name: { type: "text" } },
    run: async () => undefined,
  });
  const action = {
    id: "run",
    label: "Run",
    command: run.ref,
    presentation: "primary" as const,
    params: { kind: "test" },
    input: { name: { type: "text" as const, required: true } },
    submitLabel: "Start",
    disabled: false,
    when: "ready",
  };
  const resourceKind = defineResourceKind({ id: "ticket", label: "Ticket", icon: "ticket" });
  const view =
    kind === "dataTable"
      ? defineView({
          id: "runs",
          title: "Runs",
          body: {
            kind: "dataTable",
            resourceKind: resourceKind.ref,
            query: async () => ({ rows: [] }),
            initialPageSize: 500,
            toolbarActions: [action],
          },
        })
      : defineView({
          id: "runs",
          title: "Runs",
          body: {
            kind: "kanban",
            resourceKind: resourceKind.ref,
            query: async () => ({ rows: [] }),
            initialPageSize: 500,
            toolbarActions: [action],
          },
        });
  const runtime = normalizeExtensionSources([
    source(defineExtension({ commands: [run], resourceKinds: [resourceKind], views: [view] })),
  ]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(metadata.views[0]?.body).toMatchObject({
    resourceKind: "ticket",
    initialPageSize: 500,
    toolbarActions: [{ ...action, command: { ...run.ref, extensionId: "pstdio.lab" } }],
  });
});

test("settings controls keep the owning command and dialog fields for toolbar actions", () => {
  const change = defineCommand({
    id: "change",
    title: "Change",
    params: { name: { type: "text" } },
    run: async () => undefined,
  });
  const action = { id: "edit", label: "Edit", command: change.ref, input: { name: { type: "text" as const } } };
  const view = defineView({
    id: "settings",
    title: "Settings",
    body: { kind: "controls", query: () => ({}), toolbarActions: [action] },
  });
  const runtime = normalizeExtensionSources([source(defineExtension({ commands: [change], views: [view] }))]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(metadata.views[0]?.body).toMatchObject({
    toolbarActions: [{ ...action, command: { ...change.ref, extensionId: "pstdio.lab" } }],
  });
});

test("a controls view keeps its compact density through registration", () => {
  const view = defineView({
    id: "inspector",
    title: "Inspector",
    body: { kind: "controls", density: "compact", query: () => ({}) },
  });
  const runtime = normalizeExtensionSources([source(defineExtension({ views: [view] }))]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(metadata.views[0]?.body).toMatchObject({ kind: "controls", density: "compact" });
});
