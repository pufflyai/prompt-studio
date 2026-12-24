import { describe, expect, test } from "bun:test";
import { defineCommand, defineExtension, defineResourceKind, resourceMenuSlotRef } from "@pstdio/sdk/extensions";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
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
    const ticket = defineResourceKind({
      id: "ticket",
      menuSlots: [
        { id: "private", placement: "header-overflow", access: "owner" },
        { id: "public", placement: "header-overflow", access: "public" },
      ],
    });
    const intruder = defineCommand({
      id: "intrude",
      title: "Intrude",
      menus: [
        { slot: resourceMenuSlotRef(ticket.ref, "private") },
        { slot: resourceMenuSlotRef(ticket.ref, "public") },
      ],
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
    const project = defineResourceKind({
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
  const kind = defineResourceKind({
    id: "item",
    menuSlots: [
      { id: "private", placement: "header-overflow", access: "owner" },
      { id: "public", placement: "header-overflow", access: "public" },
    ],
  });
  const command = defineCommand({
    id: "action",
    title: "Action",
    menus: [{ slot: resourceMenuSlotRef(kind.ref, "private") }],
    async run() {},
  });
  const external = defineCommand({
    id: "external",
    title: "External",
    menus: [{ slot: resourceMenuSlotRef({ ...kind.ref, extensionId: "pstdio.owner" }, "public") }],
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

test("the runtime resolves React actions without adding presentation to commands", () => {
  const cmd = defineCommand({ id: "pin", title: "Pin", async run() {} });
  const ticket = defineResourceKind({ id: "ticket" });
  const layout = ["label", "icon"];
  const surface = [
    { kind: "resource", resource: ticket.ref, id: "tools", placement: "context-menu", access: "owner" },
    { kind: "action", command: cmd.ref, slot: resourceMenuSlotRef(ticket.ref, "tools"), layout },
  ] as const;
  const definition = defineExtension({ commands: [cmd], resourceKinds: [ticket], surface });
  const runtime = normalizeExtensionSources([source("owner", definition)]);
  expect(runtime.commands[0]).not.toHaveProperty("menus");
  layout[0] = "changed";
  expect(runtime.actionBindings[runtime.commands[0]!.id]).toMatchObject([
    { slot: { id: "pstdio.owner.resource-kind.ticket.tools" }, layout: ["label", "icon"] },
  ]);
  for (const action of [
    { ...surface[1], command: { ...cmd.ref, extensionId: "other" } },
    { ...surface[1], layout: ["icon", "icon"] },
  ]) {
    const bad = normalizeExtensionSources([source("owner", { ...definition, surface: [action] })]);
    expect(bad.diagnostics.some((d) => d.code === "invalid_extension_surface")).toBe(true);
    expect(bad.actionBindings).toEqual({});
  }
});

test("preexisting resource slots coexist with a React surface and cannot be redefined", () => {
  const resource = defineResourceKind({ id: "ticket" });
  const slot = {
    kind: "resource",
    resource: resource.ref,
    id: "tools",
    placement: "context-menu",
    access: "owner",
  } as const;
  const legacy = { legacy: { placement: "header-primary", external: false } };
  const load = (id: string) =>
    normalizeExtensionSources([
      source("owner", {
        resourceKinds: [{ ...resource, menuSlots: legacy as never }],
        surface: [{ ...slot, id }],
      }),
    ]);
  expect(load("tools").resourceKinds[0]?.contribution.menuSlots).toMatchObject({
    ...legacy,
    tools: { placement: "context-menu", external: false },
  });
  expect(load("legacy").diagnostics).toContainEqual(expect.objectContaining({ code: "invalid_extension_surface" }));
});

test("uncloneable or cyclic action data cannot prevent unrelated extensions from loading", () => {
  const cmd = defineCommand({ id: "open", title: "Open", async run() {} });
  const slot = resourceMenuSlotRef(defineResourceKind({ id: "ticket" }).ref, "tools");
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  for (const data of [
    { layout: Object.assign(["label", "icon"], { callback: () => {} }) },
    { layout: ["label", "icon"], params: cycle },
  ]) {
    const runtime = normalizeExtensionSources([
      source("bad", { commands: [cmd], surface: [{ kind: "action", command: cmd.ref, slot, ...data } as never] }),
      source("good", defineExtension({ commands: [cmd] })),
    ]);
    expect(runtime.diagnostics).toContainEqual(
      expect.objectContaining({ code: "invalid_extension_surface", extensionId: "pstdio.bad" }),
    );
    expect(runtime.commands.some((c) => c.extensionId === "pstdio.good")).toBe(true);
  }
});
