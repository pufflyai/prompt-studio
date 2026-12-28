import { describe, expect, test } from "bun:test";
import { workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import {
  defineExtension,
  defineMenuCommand,
  defineMenuResourceKind,
  defineView,
  menuSlotRef,
} from "../../test-utils/host-format";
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

describe("resource menu slot ownership", () => {
  test("rejects another extension from an owner-only menu slot but keeps public slots", () => {
    const ticket = defineMenuResourceKind({
      id: "ticket",
      menuSlots: [
        { id: "private", placement: "header-overflow", access: "owner" },
        { id: "public", placement: "header-overflow", access: "public" },
      ],
    });
    const intruder = defineMenuCommand({
      id: "intrude",
      title: "Intrude",
      menus: [{ slot: menuSlotRef(ticket.ref, "private") }, { slot: menuSlotRef(ticket.ref, "public") }],
      async run() {},
    });

    const runtime = normalizeExtensionSources([
      source("owner", defineExtension({ resourceKinds: [ticket] })),
      source("intruder", defineExtension({ commands: [intruder] })),
    ]);

    expect(runtime.actionBindings["pstdio.intruder.command.intrude"]).toEqual([
      expect.objectContaining({ slot: expect.objectContaining({ id: "pstdio.owner.resource-kind.ticket.public" }) }),
    ]);
    expect(runtime.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "extension_resource_menu_slot_closed",
        extensionId: "pstdio.intruder",
        metadata: expect.objectContaining({ failedReference: "ticket.private" }),
      }),
    );
  });

  test("rejects extension declarations of host resource kinds", () => {
    const project = defineMenuResourceKind({
      id: "project",
      menuSlots: [{ id: "intruder", placement: "header-overflow", access: "owner" }],
    });

    const runtime = normalizeExtensionSources([source("intruder", defineExtension({ resourceKinds: [project] }))]);

    expect(runtime.resourceKinds).toEqual([]);
    expect(runtime.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "extension_resource_kind_reserved",
        extensionId: "pstdio.intruder",
        metadata: expect.objectContaining({ failedReference: "project" }),
      }),
    );
  });
});

test("same-kind owners retain their own private slots and resolve explicit public slots", () => {
  const kind = defineMenuResourceKind({
    id: "item",
    menuSlots: [
      { id: "private", placement: "header-overflow", access: "owner" },
      { id: "public", placement: "header-overflow", access: "public" },
    ],
  });
  const command = defineMenuCommand({
    id: "action",
    title: "Action",
    menus: [{ slot: menuSlotRef(kind.ref, "private") }],
    async run() {},
  });
  const external = defineMenuCommand({
    id: "external",
    title: "External",
    menus: [{ slot: menuSlotRef({ ...kind.ref, extensionId: "pstdio.owner" }, "public") }],
    async run() {},
  });
  const runtime = normalizeExtensionSources([
    source("owner", defineExtension({ resourceKinds: [kind], commands: [command] })),
    source("other", defineExtension({ resourceKinds: [kind], commands: [command, external] })),
  ]);
  expect(runtime.actionBindings["pstdio.owner.command.action"][0]?.slot.id).toBe(
    "pstdio.owner.resource-kind.item.private",
  );
  expect(runtime.actionBindings["pstdio.other.command.action"][0]?.slot.id).toBe(
    "pstdio.other.resource-kind.item.private",
  );
  expect(runtime.actionBindings["pstdio.other.command.external"][0]?.slot.id).toBe(
    "pstdio.owner.resource-kind.item.public",
  );
});

test("malformed rich children never turn into chrome or disable the underlying view", () => {
  const view = defineView({ id: "test", title: "Test", body: { kind: "terminal", session: async () => ({}) } });
  const command = defineMenuCommand({ id: "start", title: "Start", async run() {} });
  const action = { kind: "action", subject: "view", command: command.ref, layout: ["icon", "label"] };
  const cyclic: Record<string, unknown> = {};
  cyclic.meta = cyclic;
  for (const child of [
    { ...action, when: cyclic },
    { ...action, layout: () => null },
    { ...action, command: { ...command.ref, extensionId: "other" } },
    { ...action, subject: { kind: "resource-kind", id: "ticket", extensionId: "other" } },
    { ...action, slot: { id: "header" } },
    { kind: "panel", id: "self", view: view.ref, side: "left" },
    { kind: "include", view: view.ref },
    { kind: "include", view: { ...view.ref, extensionId: "other" } },
  ]) {
    const runtime = normalizeExtensionSources([
      source("owner", { commands: [command], views: [{ ...view, content: [{ kind: "body" }, child] as never }] }),
    ]);
    expect(runtime.diagnostics.some((d) => d.code === "invalid_view_content")).toBe(true);
    expect(runtime.views).toHaveLength(1);
    expect(runtime.views[0].contribution.content).toEqual([{ kind: "body" }]);
    expect(Object.keys(runtime.actionBindings)).toEqual([]);
  }
});

test("a view keeps its first Activity and reports another", () => {
  const view = defineView({ id: "note", title: "Note", body: { kind: "terminal", session: async () => ({}) } });
  const content = [{ kind: "body" }, { kind: "activity" }, { kind: "activity" }] as never;
  const runtime = normalizeExtensionSources([source("owner", { views: [{ ...view, content }] })]);
  expect(runtime.views[0].contribution.content).toEqual([{ kind: "body" }, { kind: "activity" }]);
  expect(runtime.diagnostics.map(({ message }) => message).join()).toContain("Use one Activity per view");
});

test("each invalid control is dropped and reported by name while the rest of its view stays", () => {
  const session = async () => ({});
  const info = defineView({ id: "info", title: "Info", body: { kind: "terminal", session } });
  const editor = defineView({ id: "editor", title: "Editor", body: { kind: "terminal", session } });
  const command = defineMenuCommand({ id: "start", title: "Start", async run() {} });
  const action = { kind: "action", subject: "view", command: command.ref, layout: ["icon", "label"] };
  const panel = { kind: "panel", id: "details", view: info.ref, side: "right", defaultOpen: true };
  const query = async () => ({ content: [] });
  const content = [
    action,
    { ...action, command: { kind: "command", id: "missing" } },
    { ...action, subject: workbenchResourceKinds.project },
    { ...action, when: { metadata: { status: ["open", "review"] } } },
    { kind: "body" },
    panel,
    panel,
    { kind: "live", query },
    { kind: "live", query },
  ];
  const runtime = normalizeExtensionSources([
    source("owner", { commands: [command], views: [{ ...editor, content: content as never }, info] }),
  ]);
  expect(runtime.views[0].contribution.content as unknown).toEqual([action, { kind: "body" }, panel, { kind: "live" }]);
  expect(runtime.views[0].live?.queryHandlerId).toBeString();

  const diagnostics = runtime.diagnostics.filter((d) => d.code === "invalid_view_content");
  expect(diagnostics.map((d) => d.metadata?.fieldPath)).toEqual([
    "views.editor.content.1.command",
    "views.editor.content.2.subject",
    "views.editor.content.3.when.metadata.status",
    "views.editor.content.6.id",
    "views.editor.content.8",
  ]);
  for (const [index, name] of ["missing", "pstdio.project", "start", "details", "one Live"].entries())
    expect(diagnostics[index].message).toContain(name);
  expect(diagnostics.every((d) => d.metadata?.contributionId === "editor")).toBe(true);
});

test("invalid live event names are reported and the other controls stay", () => {
  const view = defineView({ id: "test", title: "Test", body: { kind: "terminal", session: async () => ({}) } });
  const live = { kind: "live", query: async () => ({ content: [] }), refreshEvents: ["saved"] };
  const runtime = normalizeExtensionSources([
    source("owner", { views: [{ ...view, content: [{ kind: "body" }, live] as never }] }),
  ]);
  expect(runtime.views[0].contribution.content).toEqual([{ kind: "body" }]);
  expect(runtime.views[0].live).toBeUndefined();
  expect(runtime.diagnostics.map((d) => d.metadata?.fieldPath)).toEqual(["views.test.content.1.refreshEvents.0"]);
});

test("content without exactly one body falls back to the plain view with one diagnostic", () => {
  const view = defineView({ id: "test", title: "Test", body: { kind: "terminal", session: async () => ({}) } });
  for (const content of [[], [{ kind: "body" }, { kind: "body" }], Array(65).fill({ kind: "body" }), "body"]) {
    const runtime = normalizeExtensionSources([source("owner", { views: [{ ...view, content: content as never }] })]);
    expect(runtime.views[0].contribution.content).toBeUndefined();
    expect(runtime.diagnostics.map((d) => d.metadata?.fieldPath)).toEqual(["views.test.content"]);
  }
});
