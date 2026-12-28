import { describe, expect, test } from "bun:test";
import {
  commandRef,
  defineCommand,
  defineMiddleware,
  defineResourceKind,
  viewDataEvents,
  workbenchResourceKinds,
} from "@pstdio/sdk/extensions";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { defineExtension, defineView } from "../../test-utils/host-format";
import type { LoadedExtensionSource } from "../loader";
import { normalizeExtensionSources } from "./index";

const source = (name: string, definition: LoadedExtensionSource["definition"]): LoadedExtensionSource => ({
  packagePath: `/fake/${name}`,
  sourcePath: `/fake/${name}/extension.ts`,
  sourceKind: "local_path",
  manifest: {
    id: `pstdio.${name}`,
    name,
    version: "1.0.0",
    publisher: "pstdio",
    main: "./extension.ts",
    enginesPstdio: `^${EXTENSION_API_VERSION}`,
  },
  definition,
});

const resolveNote = defineCommand({ id: "resolve-note", title: "Resolve note", async run() {} });

test("a public presentation provider resolves a host kind and rejects ambiguous claims", () => {
  const definition = defineExtension({
    commands: [resolveNote],
    resourcePresentations: [
      {
        resourceKind: workbenchResourceKinds.session,
        resolve: resolveNote.ref,
        refreshEvents: [viewDataEvents.sessionsChanged],
      },
    ],
  });
  const runtime = normalizeExtensionSources([source("notes", definition)]);
  expect(runtime.diagnostics).toEqual([]);
  expect(runtime.resourcePresentations).toEqual([
    {
      extensionId: "pstdio.notes",
      resourceKind: { extensionId: "pstdio", kind: "resource-kind", id: "session" },
      resolveCommand: "pstdio.notes.command.resolve-note",
      refreshEvents: [viewDataEvents.sessionsChanged.id],
    },
  ]);
  const conflict = normalizeExtensionSources([source("notes", definition), source("other", definition)]);
  expect(conflict.resourcePresentations).toEqual([]);
  expect(
    conflict.diagnostics.filter((diagnostic) => diagnostic.code === "extension_resource_presentation_invalid"),
  ).toHaveLength(2);
});

test("resource path handlers keep their prefixes and use owner commands", () => {
  const note = defineResourceKind({
    id: "note",
    paths: [{ prefix: "notes/", resolve: resolveNote.ref }],
  });
  const runtime = normalizeExtensionSources([
    source("notes", defineExtension({ commands: [resolveNote], resourceKinds: [note] })),
  ]);
  expect(runtime.resourceKinds[0]?.paths).toEqual([
    { prefix: "notes/", resolveCommand: "pstdio.notes.command.resolve-note" },
  ]);
  expect(runtime.diagnostics).toEqual([]);
});

test("resource paths cannot run another extension's command", () => {
  const note = defineResourceKind({
    id: "note",
    paths: [{ prefix: "notes/", resolve: commandRef({ extensionId: "pstdio.other", id: "resolve-note" }) }],
  });
  const runtime = normalizeExtensionSources([
    source("notes", defineExtension({ resourceKinds: [note] })),
    source("other", defineExtension({ commands: [resolveNote] })),
  ]);
  expect(runtime.resourceKinds[0]?.paths).toEqual([]);
  expect(runtime.diagnostics).toHaveLength(1);
});

describe("resource kind resolver", () => {
  test("drops a resolver that is not a command of the resource kind's extension", () => {
    const missing = defineResourceKind({ id: "note", resolve: { kind: "command", id: "missing" } });
    const foreign = defineResourceKind({
      id: "recipe",
      resolve: commandRef({ extensionId: "pstdio.other", id: "resolve-note" }),
    });

    const runtime = normalizeExtensionSources([
      source("notes", defineExtension({ resourceKinds: [missing, foreign] })),
      source("other", defineExtension({ commands: [resolveNote] })),
    ]);

    expect(runtime.resourceKinds.map((kind) => kind.resolveCommandId)).toEqual([undefined, undefined]);
    expect(runtime.diagnostics.map((diagnostic) => diagnostic.metadata?.failedReference)).toEqual([
      "pstdio.notes.command.missing",
      "pstdio.other.command.resolve-note",
    ]);
    expect(runtime.diagnostics.every((d) => d.code === "extension_resource_kind_resolver_invalid")).toBe(true);
  });
});

test("keeps an owner batch resolver and rejects a foreign batch resolver", () => {
  const note = defineResourceKind({ id: "note", resolveMany: resolveNote.ref });
  const foreign = defineResourceKind({
    id: "other-note",
    resolveMany: commandRef({ extensionId: "pstdio.other", id: "resolve-note" }),
  });
  const runtime = normalizeExtensionSources([
    source("notes", defineExtension({ commands: [resolveNote], resourceKinds: [note, foreign] })),
    source("other", defineExtension({ commands: [resolveNote] })),
  ]);
  expect(runtime.resourceKinds.map((kind) => kind.resolveManyCommandId)).toEqual([
    "pstdio.notes.command.resolve-note",
    undefined,
  ]);
  expect(runtime.diagnostics).toHaveLength(1);
});

test("qualifies related opening commands and accepts only the defining owner's command", () => {
  const valid = defineResourceKind({ id: "note", relatedOpenings: resolveNote.ref });
  const foreign = defineResourceKind({
    id: "foreign-note",
    relatedOpenings: commandRef({ extensionId: "pstdio.other", id: "resolve-note" }),
  });
  const missing = defineResourceKind({ id: "missing-note", relatedOpenings: { kind: "command", id: "missing" } });
  const runtime = normalizeExtensionSources([
    source("notes", defineExtension({ commands: [resolveNote], resourceKinds: [valid, foreign, missing] })),
    source("other", defineExtension({ commands: [resolveNote] })),
  ]);
  expect(runtime.resourceKinds.map((kind) => kind.relatedOpeningsCommandId)).toEqual([
    "pstdio.notes.command.resolve-note",
    undefined,
    undefined,
  ]);
  expect(runtime.diagnostics.map((entry) => entry.code)).toEqual([
    "extension_resource_kind_resolver_invalid",
    "extension_resource_kind_resolver_invalid",
  ]);
});

test("companion lane handlers require the authorized project and enabled target board", async () => {
  const runs: string[] = [];
  const query = defineCommand({
    id: "rows",
    title: "Rows",
    readOnly: true,
    run: async (_ctx, params: Record<string, unknown>) => {
      if ("columnKeys" in params && Array.isArray(params.columnKeys)) params.columnKeys.push("open");
      runs.push("rows");
      return {
        rows: [
          { id: "a", title: "Label", columnKey: "open", rule: { attributeId: "parent", condition: "is", value: "a" } },
        ],
        nextCursor: null,
      };
    },
  });
  const disclosure = defineCommand({
    id: "details",
    title: "Details",
    readOnly: true,
    run: async () => {
      runs.push("details");
      return { fields: [] };
    },
  });
  const boards = ["one", "two"].map((id) =>
    defineView({ id, title: id, body: { kind: "kanban", query: async () => ({ rows: [] }) } }),
  );
  const companion = source(
    "labels",
    defineExtension({
      commands: [query, disclosure],
      middlewares: [
        defineMiddleware({
          id: "observeRows",
          command: query.ref,
          run: async () => {
            runs.push("middleware");
          },
        }),
      ],
      boardLanes: [
        {
          target: { extensionId: "pstdio.notes", kind: "view", id: "one" },
          query: query.ref,
          disclosure: disclosure.ref,
        },
      ],
    }),
  );
  const isolated = normalizeExtensionSources([companion], [], { isolatedSource: true });
  expect(isolated.diagnostics.filter((item) => item.code === "invalid_board_lane")).toEqual([]);
  expect(isolated.boardLanes).toHaveLength(0);
  // Missing providers and cross-package conflicts must not block runtime replacement.
  const unbound = normalizeExtensionSources([companion]);
  expect(unbound.diagnostics.filter((d) => d.code === "invalid_board_lane").map((d) => d.severity)).toEqual([
    "warning",
  ]);
  const ambiguous = normalizeExtensionSources([
    companion,
    source("other", companion.definition),
    source("notes", defineExtension({ views: boards })),
  ]);
  expect(ambiguous.boardLanes).toHaveLength(0);
  expect(ambiguous.diagnostics.filter((d) => d.code === "invalid_board_lane").map((d) => d.severity)).toEqual([
    "warning",
    "warning",
  ]);
  const runtime = normalizeExtensionSources([companion, source("notes", defineExtension({ views: boards }))]);
  expect(runtime.middlewares).toHaveLength(1);
  const { createCommandRunner } = await import("../runner/runner");
  const { makeStorage, stubEnvironment } = await import("../runner/runner.test-fixture");
  const events: string[] = [];
  const runner = createCommandRunner(runtime, {
    buildEnvironment: () => stubEnvironment(makeStorage().api),
    onDidDispatchEvent: (id) => {
      events.push(id);
    },
  });
  expect(runtime.boardLanes).toHaveLength(1);
  const lane = runtime.boardLanes![0]!;
  const withoutView = createCommandRunner(normalizeExtensionSources([companion]), {
    buildEnvironment: () => stubEnvironment(makeStorage().api),
  });
  const denied = await withoutView.execute({
    commandId: lane.queryHandlerId,
    projectId: "p",
    params: { viewId: lane.viewId, projectId: "p", columnKeys: ["open"], limit: 1 },
  });
  expect(denied).toMatchObject({ ok: false, status: "rejected" });
  expect(runs).toEqual([]);
  for (const commandId of [lane.queryHandlerId, lane.disclosureHandlerId!]) {
    const params = { viewId: lane.viewId, projectId: "p", columnKeys: ["open"], limit: 1, rowId: "a" };
    expect((await runner.execute({ commandId, projectId: "other", params })).ok).toBe(false);
    expect(
      (await runner.execute({ commandId, projectId: "p", params: { ...params, viewId: runtime.views[1]!.id } })).ok,
    ).toBe(false);
    expect((await runner.execute({ commandId, projectId: "p", params })).ok).toBe(true);
  }
  expect(runs).toEqual(["rows", "details"]);
  const ordinaryCommand = defineCommand({ id: "ordinary", title: "Ordinary", cli: true, run: () => "available" });
  const invalidClaim = source(
    "labels",
    defineExtension({
      commands: [ordinaryCommand],
      boardLanes: [
        {
          target: { extensionId: "pstdio.notes", kind: "view", id: "one" },
          query: ordinaryCommand.ref,
        },
      ],
    }),
  );
  const withOrdinary = normalizeExtensionSources([invalidClaim, source("notes", defineExtension({ views: boards }))]);
  const ordinary = createCommandRunner(withOrdinary, { buildEnvironment: () => stubEnvironment(makeStorage().api) });
  expect(withOrdinary.boardLanes).toHaveLength(0);
  expect(withOrdinary.diagnostics.some((entry) => entry.code === "invalid_board_lane")).toBe(true);
  expect(await ordinary.execute({ commandId: "pstdio.labels.command.ordinary", projectId: "p" })).toMatchObject({
    ok: true,
    value: "available",
  });
  const wrongColumns = await runner.execute({
    commandId: lane.queryHandlerId,
    projectId: "p",
    params: { viewId: lane.viewId, projectId: "p", columnKeys: ["closed"], limit: 1 },
  });
  expect(wrongColumns.ok).toBe(false);
  expect(events).toEqual([]);
  const competing = normalizeExtensionSources([
    companion,
    source("invalid", invalidClaim.definition),
    source("notes", defineExtension({ views: boards })),
  ]);
  expect(competing.boardLanes).toEqual(runtime.boardLanes);
  const validLane = companion.definition.boardLanes![0]!;
  for (const flags of [
    {},
    { readOnly: true, requiresOwnerConfirmation: true },
    { readOnly: true, confirmation: { kind: "delete", confirmedParam: "confirmed" } },
    { readOnly: true, resourceMutation: { kind: "remove", resourceType: "note", idParam: "id" } },
    { readOnly: true, copyResultToClipboard: true },
  ] as const) {
    const unsuitable = defineCommand({ id: "action", title: "Action", run: () => null, ...flags });
    const sourceWithAction = source(
      "labels",
      defineExtension({ commands: [unsuitable], boardLanes: [{ target: validLane.target, query: unsuitable.ref }] }),
    );
    const checked = normalizeExtensionSources([sourceWithAction], [], { isolatedSource: true });
    expect(checked.diagnostics.some((entry) => entry.code === "invalid_board_lane")).toBe(true);
    expect(checked.boardLaneCommands?.has("pstdio.labels.command.action")).toBe(false);
  }
  for (const boardLanes of [
    {},
    [null],
    [{ ...validLane, refreshEvents: "notes.changed" }],
    [{ ...validLane, refreshEvents: [null] }],
    [{ ...validLane, columnGrouping: 42 }],
  ]) {
    const malformed = source("broken", defineExtension({ boardLanes: boardLanes as never }));
    expect(
      normalizeExtensionSources([malformed], [], { isolatedSource: true }).diagnostics.some(
        (entry) => entry.code === "invalid_board_lane",
      ),
    ).toBe(true);
    const recovered = normalizeExtensionSources([
      malformed,
      companion,
      source("notes", defineExtension({ views: boards })),
    ]);
    expect(recovered.boardLanes).toHaveLength(1);
    expect(recovered.diagnostics.some((entry) => entry.code === "invalid_board_lane")).toBe(true);
  }
});
