import { describe, expect, test } from "bun:test";
import {
  defineCommand,
  defineConnection,
  defineMode,
  defineNavigationItem,
  defineNavigationTree,
  definePage,
  definePlacement,
  defineResourceKind,
  defineStatusBarItem,
  defineWorkspaceType,
  packageAsset,
  workbenchModes,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { workbenchExtensionMetadataSchema } from "pst-api-contracts";
import type { LoadedExtensionSource } from "../../runtime/loader";
import { normalizeExtensionSources } from "../../runtime/normalize";
import {
  defineExtension,
  defineMenuCommand,
  defineMenuResourceKind,
  defineView,
  menuSlotRef,
} from "../../test-utils/host-format";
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
    enginesPstdio: "^0.1.0",
  },
  definition,
});
test("publishes declared workspace providers without running project discovery", () => {
  const provider = defineWorkspaceType({
    id: "git",
    label: "Git worktree",
    icon: "git-branch",
    discover: () => {
      throw new Error("Inventory must not depend on project discovery");
    },
    create: async () => {
      throw new Error("Not called");
    },
    resolve: async () => {
      throw new Error("Not called");
    },
  });
  const runtime = normalizeExtensionSources([source(defineExtension({ workspaceTypes: [provider] }))]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(metadata).toHaveProperty("workspaceTypes", [
    {
      id: "pstdio.lab.workspace-type.git",
      localId: "git",
      extensionId: "pstdio.lab",
      label: "Git worktree",
      icon: "git-branch",
    },
  ]);
});
test("preserves clipboard command declarations through normalization and public metadata", () => {
  const command = defineCommand({
    id: "copy-reference",
    title: "Copy reference",
    copyResultToClipboard: true,
    run: () => "reference",
  });
  const runtime = normalizeExtensionSources([source(defineExtension({ commands: [command] }))]);
  const metadata = createWorkbenchExtensionMetadata({ runtime });
  expect(metadata.commands[0]?.copyResultToClipboard).toBe(true);
});
test("publishes mutation declarations with the commands the workbench can run", () => {
  const publish = defineCommand({ id: "publish", title: "Publish artifact", mutating: true, run: () => {} });
  const inspect = defineCommand({ id: "inspect", title: "Inspect artifact", run: () => {} });
  Reflect.set(inspect, "readOnly", "false");
  const read = defineCommand({ id: "read", title: "Read artifact", readOnly: true, run: () => {} });
  const runtime = normalizeExtensionSources([source(defineExtension({ commands: [publish, inspect, read] }))]);
  const { commands } = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(commands.find(({ localId }) => localId === "publish")?.mutating).toBe(true);
  expect(commands.find(({ localId }) => localId === "inspect")?.mutating).toBeUndefined();
  expect(commands.find(({ localId }) => localId === "inspect")?.readOnly).toBeUndefined();
  expect(commands.find(({ localId }) => localId === "read")?.readOnly).toBe(true);
});
test("keeps status detail views qualified through runtime normalization and public metadata", () => {
  const view = defineView({
    id: "details",
    title: "Details",
    body: { kind: "webview", entry: packageAsset("./details.tsx", "file:///fake/lab/") },
  });
  const item = defineStatusBarItem({
    id: "activity",
    view: view.ref,
    popover: view.ref,
    slot: workbenchSlots.statusBarTrailing,
  });
  const runtime = normalizeExtensionSources([source(defineExtension({ views: [view], statusBarItems: [item] }))]);
  const metadata = createWorkbenchExtensionMetadata({ runtime, resolveWebview: () => null });
  expect(runtime.statusBarItems[0]?.contribution.popover).toEqual({
    extensionId: "pstdio.lab",
    kind: "view",
    id: "details",
  });
  expect(metadata.statusBarItems[0]?.popover).toEqual({
    extensionId: "pstdio.lab",
    kind: "view",
    id: "details",
  });
});
test("publishes explicit page slot replacements as qualified placement references", () => {
  const view = defineView({
    id: "browser",
    title: "Browser",
    body: { kind: "webview", entry: packageAsset("./browser.tsx", "file:///fake/lab/") },
  });
  const placement = definePlacement({
    id: "browser",
    mode: workbenchModes.project,
    region: "main",
    replaces: [{ kind: "page-slot", page: { kind: "page", id: "library" }, id: "list" }],
    item: { kind: "view", view: view.ref, presence: "closed" },
  });
  const runtime = normalizeExtensionSources([source(defineExtension({ views: [view], placements: [placement] }))]);
  const metadata = createWorkbenchExtensionMetadata({ runtime, resolveWebview: () => null });
  expect(metadata.placements[0]?.replaces).toEqual([
    { kind: "page-slot", page: { extensionId: "pstdio.lab", kind: "page", id: "library" }, id: "list" },
  ]);
});
const overflowSlot = menuSlotRef({ id: "workspace" }, "headerOverflow");
describe("createWorkbenchExtensionMetadata", () => {
  test("preserves resource action availability through normalized metadata", () => {
    const note = defineMenuResourceKind({
      id: "note",
      menuSlots: [{ id: "actions", placement: "context-menu", access: "owner" }],
    });
    const rename = defineMenuCommand({
      id: "rename",
      title: "Rename",
      menus: [
        {
          slot: menuSlotRef(note.ref, "actions"),
          disabledWhen: { resourceType: [note.ref], metadata: { writable: false } },
          disabledReason: "Notes are read-only.",
        },
      ],
      run() {},
    });
    const runtime = normalizeExtensionSources([source(defineExtension({ commands: [rename], resourceKinds: [note] }))]);
    const metadata = createWorkbenchExtensionMetadata({ runtime, resolveWebview: () => null });
    expect(metadata.menuContributions[0]).toMatchObject({
      disabledWhen: { resourceType: ["pstdio.lab.note"], metadata: { writable: false } },
      disabledReason: "Notes are read-only.",
    });
  });
  test("preserves opt-in resource mutations through command metadata", () => {
    const resourceMutation = { kind: "rename" as const, resourceType: "note", idParam: "noteId", labelParam: "title" };
    const rename = defineCommand({ id: "rename", title: "Rename note", resourceMutation, async run() {} });
    const runtime = normalizeExtensionSources([source(defineExtension({ commands: [rename] }))]);
    const metadata = createWorkbenchExtensionMetadata({ runtime, resolveWebview: () => null });
    expect(metadata.commands[0]?.resourceMutation).toEqual(resourceMutation);
  });

  test("preserves native command confirmation through normalization and transport metadata", () => {
    const confirmation = {
      kind: "delete" as const,
      subjectParam: "path",
      confirmedParam: "confirmed",
      buttonLabel: "Delete",
    };
    const remove = defineCommand({ id: "delete-file", title: "Delete file", confirmation, async run() {} });
    const runtime = normalizeExtensionSources([source(defineExtension({ commands: [remove] }))]);
    expect(runtime.commands[0]?.confirmation).toEqual(confirmation);
    const metadata = workbenchExtensionMetadataSchema.parse(
      createWorkbenchExtensionMetadata({ runtime, resolveWebview: () => null }),
    );
    expect(metadata.commands[0]?.confirmation).toEqual(confirmation);
  });

  test("publishes resource menu slot declarations", () => {
    const resourceKind = defineMenuResourceKind({
      id: "note",
      menuSlots: [
        { id: "headerPrimary", placement: "header-primary", access: "owner", order: 20 },
        { id: "context", placement: "context-menu", access: "public" },
      ],
    });
    const runtime = normalizeExtensionSources([source(defineExtension({ resourceKinds: [resourceKind] }))]);
    const metadata = createWorkbenchExtensionMetadata({ runtime, resolveWebview: () => null });
    expect(metadata.resourceKinds[0]?.menuSlots).toEqual([
      { id: "headerPrimary", placement: "header-primary", access: "owner", order: 20 },
      { id: "context", placement: "context-menu", access: "public" },
    ]);
  });
  test("publishes the resource kind resolver as a qualified command id", () => {
    const resolveNote = defineCommand({ id: "resolve-note", title: "Resolve note", async run() {} });
    const note = defineResourceKind({ id: "note", resolve: resolveNote.ref, relatedOpenings: resolveNote.ref });
    const runtime = normalizeExtensionSources([
      source(defineExtension({ commands: [resolveNote], resourceKinds: [note] })),
    ]);
    const metadata = createWorkbenchExtensionMetadata({ runtime, resolveWebview: () => null });
    expect(metadata.resourceKinds[0]?.resolveCommand).toBe("pstdio.lab.command.resolve-note");
    expect(metadata.resourceKinds[0]?.relatedOpeningsCommand).toBe("pstdio.lab.command.resolve-note");
  });
  test("publishes named connection settings metadata without credentials", () => {
    const connection = defineConnection({
      id: "control-plane",
      label: "Control plane",
      baseUrl: "https://control.example.test:443/",
      scope: "global",
      transport: "http",
      auth: { type: "bearer" },
      allowedMethods: ["GET"],
      allowedPathPrefixes: ["/v1/workspaces"],
      check: { method: "GET", path: "/v1/workspaces/health" },
    });
    const oauth = defineConnection({
      id: "crm",
      label: "CRM",
      transport: "mcp",
      auth: { type: "oauth", resourceUrl: "https://crm.example.test/mcp", scopes: ["read"] },
      allowedTools: ["read_accounts"],
    });
    const invalid = defineConnection({ ...connection, id: "invalid", baseUrl: "https://control.example.test/v1" });
    const missingAuth = {
      ...defineConnection({ ...connection, id: "missing-auth" }),
      auth: undefined,
    } as unknown as typeof connection;
    const runtime = normalizeExtensionSources([
      source(defineExtension({ connections: [connection, oauth, invalid, missingAuth] })),
    ]);
    expect(runtime.diagnostics).toContainEqual(expect.objectContaining({ code: "invalid_connection_origin" }));
    expect(runtime.diagnostics).toContainEqual(expect.objectContaining({ code: "invalid_connection_auth" }));
    const metadata = createWorkbenchExtensionMetadata({ runtime, resolveWebview: () => null });
    expect(metadata.connections).toEqual([
      {
        id: "pstdio.lab.connection.control-plane",
        localId: "control-plane",
        extensionId: "pstdio.lab",
        label: "Control plane",
        baseUrl: "https://control.example.test",
        authType: "bearer",
        supportsCheck: true,
        scope: "global",
      },
      {
        id: "pstdio.lab.connection.crm",
        localId: "crm",
        extensionId: "pstdio.lab",
        label: "CRM",
        authType: "oauth",
        supportsCheck: false,
      },
    ]);
  });
});
describe("createWorkbenchExtensionMetadata navigation", () => {
  test("publishes alpha.4 view, placement, and navigation arrays without renderer records", () => {
    const mode = defineMode({ id: "review", label: "Review", regions: ["main", "side"] });
    const open = defineCommand({ id: "open", title: "Open", run: async () => undefined });
    const runKind = defineResourceKind({ id: "run" });
    const view = defineView({
      id: "tickets",
      title: "Tickets",
      body: { kind: "webview", entry: packageAsset("./views/tickets.tsx", "file:///fake/lab/") },
    });
    const page = definePage({
      id: "tickets",
      title: "Tickets",
      path: "tickets",
      mode: mode.ref,
      main: {
        kind: "view",
        view: view.ref,
        cardinality: "one",
        mountStrategy: "keep-mounted",
        tab: {
          query: async () => ({ label: "Current ticket" }),
          refreshEvents: [{ kind: "event", id: "command.completed:open" }],
        },
      },
      slots: [],
    });
    const runtime = normalizeExtensionSources([
      source(
        defineExtension({
          commands: [open],
          modes: [mode],
          pages: [page],
          views: [view],
          resourceKinds: [runKind],
          placements: [
            definePlacement({
              id: "tickets.review",
              mode: mode.ref,
              addableIn: ["main"],
              item: { kind: "view", view: view.ref, presence: "open" },
              region: "main",
              tab: {
                query: async () => ({ label: "Tickets" }),
                refreshEvents: [{ kind: "event", id: "command.completed:open" }],
              },
            }),
            definePlacement({
              id: "runs.review",
              mode: mode.ref,
              item: {
                kind: "binding",
                binding: {
                  kinds: [runKind.ref],
                  view: view.ref,
                  cardinality: "many",
                  add: { kind: "command", target: { command: open.ref, params: { source: "placement" } } },
                },
              },
              region: "side",
            }),
          ],
          navigationItems: [
            defineNavigationItem({
              id: "tickets",
              owner: workbenchModes.project,
              slot: "content",
              label: "Tickets",
              action: { kind: "page", page: page.ref },
            }),
          ],
        }),
      ),
    ]);
    const metadata = createWorkbenchExtensionMetadata({
      runtime,
      resolveWebview: ({ webview }) => ({
        ...webview,
        runtimeUrl: "/extension-assets/runtime.js",
        moduleUrl: "/extension-assets/tickets.js",
      }),
    });
    expect(metadata.views[0]).toMatchObject({
      id: "pstdio.lab.view.tickets",
      localId: "tickets",
      extensionId: "pstdio.lab",
      body: { kind: "webview" },
    });
    expect(metadata.placements[0]).toMatchObject({
      id: "pstdio.lab.placement.tickets.review",
      addableIn: ["main"],
      mode: { extensionId: "pstdio.lab", kind: "mode", id: "review" },
      item: {
        kind: "view",
        view: { extensionId: "pstdio.lab", kind: "view", id: "tickets" },
        presence: "open",
      },
      tab: {
        queryHandlerId: "pstdio.lab.placement.tickets.review.tab.query",
        refreshEventIds: ["command.completed:pstdio.lab.command.open"],
      },
    });
    expect(metadata.placements[1]).toMatchObject({
      id: "pstdio.lab.placement.runs.review",
      item: {
        kind: "binding",
        binding: {
          cardinality: "many",
          add: {
            kind: "command",
            target: {
              command: { extensionId: "pstdio.lab", kind: "command", id: "open" },
              params: { source: "placement" },
            },
          },
        },
      },
    });
    expect(metadata.pages[0]?.main).toMatchObject({
      mountStrategy: "keep-mounted",
      tab: {
        queryHandlerId: "pstdio.lab.page.tickets.$main.tab.query",
        refreshEventIds: ["command.completed:pstdio.lab.command.open"],
      },
    });
    expect(metadata.navigationItems[0]?.action).toEqual({
      kind: "page",
      page: { extensionId: "pstdio.lab", kind: "page", id: "tickets" },
    });
    expect(metadata).not.toHaveProperty("panels");
    expect(metadata).not.toHaveProperty("kanbanRenderers");
  });
});
describe("createWorkbenchExtensionMetadata pages", () => {
  test("publishes pages and keeps page and panel targets explicit", () => {
    const view = defineView({
      id: "tickets",
      title: "Tickets",
      body: { kind: "webview", entry: packageAsset("./views/tickets.tsx", "file:///fake/lab/") },
    });
    const page = definePage({
      id: "tickets",
      title: "Tickets",
      path: "tickets",
      mode: workbenchModes.project,
      main: {
        kind: "panels",
        empty: view.ref,
      },
      slots: [
        {
          id: "tools",
          region: "side",
          addableIn: ["side"],
          movableTo: ["side"],
          item: {
            kind: "view",
            view: view.ref,
            presence: "open",
          },
        },
      ],
    });
    const runtime = normalizeExtensionSources([
      source(
        defineExtension({
          views: [view],
          pages: [page],
          navigationItems: [
            defineNavigationItem({
              id: "tickets",
              owner: workbenchModes.project,
              slot: "content",
              label: "Tickets",
              action: {
                kind: "compound",
                targets: [
                  { kind: "page", page: page.ref },
                  { kind: "panel", panel: page.panels.tools },
                ],
              },
            }),
          ],
        }),
      ),
    ]);
    const metadata = createWorkbenchExtensionMetadata({ runtime, resolveWebview: () => null });
    expect(metadata.pages[0]).toMatchObject({
      id: "pstdio.lab.page.tickets",
      mode: { extensionId: "pstdio", kind: "mode", id: "project" },
      main: {
        kind: "panels",
        empty: { extensionId: "pstdio.lab", kind: "view", id: "tickets" },
      },
      slots: [
        {
          id: "tools",
          region: "side",
          addableIn: ["side"],
          movableTo: ["side"],
          item: { kind: "view", presence: "open", view: { extensionId: "pstdio.lab", kind: "view", id: "tickets" } },
        },
      ],
    });
    expect(metadata.navigationItems[0]?.action).toEqual({
      kind: "compound",
      targets: [
        { kind: "page", page: { extensionId: "pstdio.lab", kind: "page", id: "tickets" } },
        {
          kind: "panel",
          panel: {
            kind: "page-slot",
            page: { extensionId: "pstdio.lab", kind: "page", id: "tickets" },
            id: "tools",
          },
        },
      ],
    });
  });
  test.each([
    undefined,
    "selection",
    "project",
  ] as const)("publishes navigation tree resource scope and normalized refs (%s)", (resourceScope) => {
    const tree = defineView({
      id: "files",
      title: "Files",
      body: { kind: "tree", body: async () => [] },
    });
    const page = definePage({
      id: "ticket",
      title: "Ticket",
      path: "ticket",
      mode: workbenchModes.project,
      main: {
        kind: "view",
        view: tree.ref,
        cardinality: "one",
      },
      slots: [],
    });
    const runtime = normalizeExtensionSources([
      source(
        defineExtension({
          views: [tree],
          pages: [page],
          navigationTrees: [
            defineNavigationTree({ id: "files", owner: page.ref, slot: "footer", view: tree.ref, resourceScope }),
          ],
        }),
      ),
    ]);
    const metadata = createWorkbenchExtensionMetadata({ runtime, resolveWebview: () => null });
    expect(metadata.navigationTrees).toEqual([
      {
        id: "pstdio.lab.navigation-tree.files",
        extensionId: "pstdio.lab",
        owner: { extensionId: "pstdio.lab", kind: "page", id: "ticket" },
        slot: "footer",
        view: { extensionId: "pstdio.lab", kind: "view", id: "files" },
        ...(resourceScope ? { resourceScope } : {}),
      },
    ]);
  });
});

test("an extension navigation item can opt into activity for its own resource kind", () => {
  const heads = defineCommand({ id: "heads", title: "Read note changes", async run() {} });
  const browse = defineCommand({ id: "browse", title: "Browse changed notes", readOnly: true, async run() {} });
  const write = defineCommand({
    id: "rename",
    title: "Rename note",
    resourceMutation: { kind: "rename", resourceType: "notes", idParam: "id", labelParam: "title" },
    async run() {},
  });
  const notes = defineResourceKind({ id: "notes", changes: { heads: heads.ref, read: heads.ref } });
  const nav = defineNavigationItem({
    id: "notes",
    owner: workbenchModes.project,
    label: "Notes",
    action: { kind: "command", target: { command: browse.ref } },
    activity: {
      resourceKind: notes.ref,
      browseHeads: browse.ref,
      refreshEvents: ["pstdio.lab.notes-changed"],
      refreshFields: ["title"],
    },
  });
  const foreign = defineNavigationItem({
    id: "foreign",
    owner: nav.owner,
    label: "Foreign",
    action: nav.action,
    activity: { ...nav.activity, resourceKind: { ...notes.ref, extensionId: "outside" } },
  });
  const invalid = defineNavigationItem({
    id: "writes",
    owner: nav.owner,
    label: "Writes",
    action: nav.action,
    activity: { ...nav.activity, browseHeads: write.ref },
  });
  const runtime = normalizeExtensionSources([
    source(
      defineExtension({
        commands: [heads, browse, write],
        resourceKinds: [notes],
        navigationItems: [nav, foreign, invalid],
      }),
    ),
  ]);
  const metadata = createWorkbenchExtensionMetadata({ runtime, resolveWebview: () => null });
  expect(metadata.navigationItems).toMatchObject([
    { label: "Notes", activityRefreshEvents: ["pstdio.lab.notes-changed"], activityRefreshFields: ["title"] },
    { id: "pstdio.lab.navigation-item.foreign" },
    { id: "pstdio.lab.navigation-item.writes" },
  ]);
  expect(metadata.navigationItems[1].activityRefreshEvents).toBeUndefined();
  expect(metadata.navigationItems[2].activityRefreshEvents).toBeUndefined();
});

test("rich children stay on their view and contribute no workbench menus", () => {
  const command = defineCommand({ id: "start", title: "Start", async run() {} });
  const view = defineView({ id: "test", title: "Test", body: { kind: "terminal", session: async () => ({}) } });
  const info = defineView({ id: "info", title: "Info", body: { kind: "terminal", session: async () => ({}) } });
  const runtime = normalizeExtensionSources([
    source(
      defineExtension({
        commands: [command],
        views: [
          {
            ...view,
            content: [
              { kind: "body" },
              { kind: "action", subject: "view", command: command.ref, layout: ["icon", "label"] },
              { kind: "panel", id: "details", side: "right", view: info.ref },
            ],
          },
          info,
        ],
      }),
    ),
  ]);
  expect(runtime.diagnostics).toEqual([]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(metadata.views.find((v) => v.id.endsWith(".test"))?.content?.map((c) => c.kind)).toEqual([
    "body",
    "action",
    "panel",
  ]);
  expect(metadata.menuContributions).toEqual([]);
  expect(metadata.viewMenus).toEqual([]);
  expect(Object.keys(runtime.actionBindings)).toEqual([]);
});
test("old declarations do not opt into a layout via unrelated fields", () => {
  const legacy = { slot: overflowSlot, layout: "dense" };
  const action = defineMenuCommand({ id: "action", title: "Action", menus: [legacy], async run() {} });
  const runtime = normalizeExtensionSources([source(defineExtension({ commands: [action] }))]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(metadata.menuContributions[0]).not.toHaveProperty("layout");
});

test("older definitions retain inherited placement and disabled conditions", () => {
  class LegacyAction {
    get slot() {
      return overflowSlot;
    }
    get disabledWhen() {
      return { metadata: { locked: true } };
    }
  }
  const action = defineMenuCommand({ id: "lock", title: "Lock", menus: [new LegacyAction()], async run() {} });
  const runtime = normalizeExtensionSources([source(defineExtension({ commands: [action] }))]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(metadata.menuContributions[0]).toMatchObject({
    slotId: overflowSlot.id,
    disabledWhen: { metadata: { locked: true } },
  });
});
test("live content keeps executable code in a private handler for its view", () => {
  const view = defineView({ id: "test", title: "Test", body: { kind: "terminal", session: async () => ({}) } });
  const query = async () => ({ content: [] });
  const runtime = normalizeExtensionSources([
    source(defineExtension({ views: [{ ...view, content: [{ kind: "live", query }, { kind: "body" }] }] })),
  ]);
  expect(runtime.diagnostics).toEqual([]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  const record = metadata.views[0];
  expect(record.content).toEqual([{ kind: "live" }, { kind: "body" }]);
  expect(record.live?.queryHandlerId).toBeTruthy();
  expect(
    runtime.privateHandlers.some((handler) => handler.id === record.live?.queryHandlerId && handler.handler === query),
  ).toBe(true);
  expect(metadata.menuContributions).toEqual([]);
});
