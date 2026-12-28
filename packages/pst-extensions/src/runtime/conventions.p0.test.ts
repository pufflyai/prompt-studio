import { describe, expect, test } from "bun:test";
import {
  defineCommand,
  defineMode,
  defineNavigationItem,
  defineNavigationTree,
  definePage,
  definePlacement,
  defineStatusBarItem,
  type NavigationOwnerRef,
  packageAsset,
  type ViewRef,
  workbenchModes,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { defineExtension, defineView } from "../test-utils/host-format";
import { collectConventionDiagnostics } from "./conventions";
import type { LoadedExtensionSource } from "./loader";
import { normalizeExtensionSources } from "./normalize";

const wrap = (name: string, definition: LoadedExtensionSource["definition"]): LoadedExtensionSource => ({
  packagePath: `/fake/${name}`,
  sourcePath: `/fake/${name}/extension.ts`,
  sourceKind: "local_path",
  manifest: {
    id: `pstdio.${name}`,
    name,
    version: "1.0.0",
    publisher: "pstdio",
    main: "./extension.ts",
    enginesPstdio: "^0.1.0",
  },
  definition,
});
describe("extension convention diagnostics", () => {
  test("reports a missing status detail view", () => {
    const view = defineView({
      id: "status",
      title: "Status",
      body: { kind: "webview", entry: packageAsset("./status.tsx", "file:///fake/lab/") },
    });
    const item = defineStatusBarItem({
      id: "status",
      view: view.ref,
      popover: { kind: "view", id: "missing" },
      slot: workbenchSlots.statusBarTrailing,
    });
    const runtime = normalizeExtensionSources([
      wrap("lab", defineExtension({ views: [view], statusBarItems: [item] })),
    ]);
    const diagnostics = collectConventionDiagnostics(runtime).filter(
      (item) => item.code === "extension_view_reference_missing",
    );
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.metadata).toMatchObject({ failedReference: "pstdio.lab.view.missing" });
  });
  test("flags unknown icon names", () => {
    const runtime = normalizeExtensionSources([
      wrap(
        "lab",
        defineExtension({
          modes: [
            defineMode({ id: "good", label: "Good", icon: "flask-conical", regions: ["main"] }),
            defineMode({ id: "also-good", label: "Also good", icon: "FileText", regions: ["main"] }),
            defineMode({ id: "bad", label: "Bad", icon: "definitely-not-an-icon", regions: ["main"] }),
          ],
        }),
      ),
    ]);
    const diagnostics = collectConventionDiagnostics(runtime).filter((item) => item.code === "extension_icon_unknown");
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.metadata).toMatchObject({ icon: "definitely-not-an-icon" });
  });
  test("flags unknown icon names on actions composed inside a view", () => {
    const open = defineCommand({ id: "open", title: "Open", async run() {} });
    const editor = defineView({ id: "editor", title: "Editor", body: { kind: "terminal", session: async () => ({}) } });
    const action = { kind: "action" as const, subject: "view" as const, command: open.ref, layout: ["icon", "label"] };
    const content = [{ kind: "body" as const }, { ...action, icon: "archive" }, { ...action, icon: "archvie" }];
    const runtime = normalizeExtensionSources([
      wrap("lab", defineExtension({ commands: [open], views: [{ ...editor, content }] })),
    ]);
    const diagnostics = collectConventionDiagnostics(runtime).filter((item) => item.code === "extension_icon_unknown");
    expect(diagnostics.map((item) => item.metadata?.icon)).toEqual(["archvie"]);
  });
  test("accepts dotted kebab-case local ids", () => {
    const runtime = normalizeExtensionSources([
      wrap(
        "planner",
        defineExtension({
          commands: [
            defineCommand({ id: "create-ticket", title: "Create", async run() {} }),
            defineCommand({ id: "ticket-status.create", title: "Create status", async run() {} }),
          ],
        }),
      ),
    ]);
    const diagnostics = collectConventionDiagnostics(runtime).filter(
      (item) => item.code === "extension_contribution_id_invalid",
    );
    expect(diagnostics).toEqual([]);
  });
  test("rejects camelCase and snake_case local ids with the grammar", () => {
    const runtime = normalizeExtensionSources([
      wrap(
        "planner",
        defineExtension({
          commands: [
            defineCommand({ id: "ticketStatus.create", title: "Create status", async run() {} }),
            defineCommand({ id: "use_reports", title: "Use reports", async run() {} }),
          ],
        }),
      ),
    ]);
    const diagnostics = collectConventionDiagnostics(runtime).filter(
      (item) => item.code === "extension_contribution_id_invalid",
    );
    expect(diagnostics.map((item) => item.severity)).toEqual(["error", "error"]);
    expect(diagnostics.map((item) => item.metadata?.invalidId).sort()).toEqual(["ticketStatus.create", "use_reports"]);
    expect(diagnostics[0]?.message).toContain("kebab-case");
  });
  test("flags dangling typed command and view references", () => {
    const view = defineView({
      id: "existing",
      title: "Existing",
      body: { kind: "webview", entry: packageAsset("./existing.tsx", "file:///fake/lab/") },
    });
    const runtime = normalizeExtensionSources([
      wrap(
        "lab",
        defineExtension({
          views: [view],
          navigationItems: [
            defineNavigationItem({
              id: "dangling-command",
              owner: workbenchModes.project,
              slot: "content",
              label: "Dangling command",
              action: { kind: "command", target: { command: { kind: "command", id: "missing" } } },
            }),
          ],
          placements: [
            definePlacement({
              id: "dangling-view",
              mode: workbenchModes.project,
              item: { kind: "view", view: { kind: "view", id: "missing" }, presence: "open" },
              region: "main",
            }),
          ],
        }),
      ),
    ]);
    expect(collectConventionDiagnostics(runtime)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "extension_command_reference_missing",
          metadata: expect.objectContaining({ failedReference: "pstdio.lab.command.missing" }),
        }),
        expect.objectContaining({
          code: "extension_view_reference_missing",
          metadata: expect.objectContaining({ failedReference: "pstdio.lab.view.missing" }),
        }),
      ]),
    );
  });
  test("flags missing navigation owners and non-tree navigation views", () => {
    const pageView = defineView({
      id: "page",
      title: "Page",
      body: { kind: "webview", entry: packageAsset("./page.tsx", "file:///fake/lab/") },
    });
    const page = definePage({
      id: "existing",
      title: "Existing",
      path: "existing",
      mode: workbenchModes.project,
      main: {
        kind: "view",
        view: pageView.ref,
        cardinality: "one",
      },
      slots: [],
    });
    const runtime = normalizeExtensionSources([
      wrap(
        "lab",
        defineExtension({
          views: [pageView],
          pages: [page],
          navigationItems: [
            defineNavigationItem({
              id: "missing-owner",
              owner: { kind: "page", id: "missing" },
              label: "Missing owner",
              action: { kind: "page", page: page.ref },
            }),
          ],
          navigationTrees: [
            defineNavigationTree({
              id: "wrong-view-kind",
              owner: page.ref,
              view: pageView.ref,
            }),
          ],
        }),
      ),
    ]);
    expect(collectConventionDiagnostics(runtime)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "extension_navigation_owner_missing",
          metadata: expect.objectContaining({ failedReference: "pstdio.lab.page.missing" }),
        }),
        expect.objectContaining({
          code: "extension_navigation_tree_view_invalid",
          metadata: expect.objectContaining({ failedReference: "pstdio.lab.view.page" }),
        }),
      ]),
    );
  });
});

test("optional tree owners tolerate only an absent foreign extension", () => {
  const tree = defineView({ id: "tree", title: "Items", body: { kind: "tree", body: async () => [] } });
  const owner = { kind: "page", extensionId: "pstdio.provider", id: "workspace" } as const;
  const consumer = (optionalOwner = true, selectedOwner: NavigationOwnerRef = owner, view: ViewRef = tree.ref) =>
    wrap(
      "consumer",
      defineExtension({
        views: [tree],
        navigationTrees: [defineNavigationTree({ id: "items", owner: selectedOwner, view, optionalOwner })],
      }),
    );
  const codes = (sources: LoadedExtensionSource[]) =>
    collectConventionDiagnostics(normalizeExtensionSources(sources)).map((item) => item.code);
  expect(codes([consumer()])).not.toContain("extension_navigation_owner_missing");
  expect(codes([consumer(false)])).toContain("extension_navigation_owner_missing");
  expect(codes([consumer(true, { ...owner, extensionId: "pstdio.consumer" })])).toContain(
    "extension_navigation_owner_missing",
  );
  const provider = wrap(
    "provider",
    defineExtension({
      views: [tree],
      pages: [
        definePage({
          id: "workspace",
          title: "Workspace",
          path: "workspace",
          mode: workbenchModes.project,
          main: { kind: "view", view: tree.ref, cardinality: "one" },
          slots: [],
        }),
      ],
    }),
  );
  expect(codes([consumer(), provider])).not.toContain("extension_navigation_owner_missing");
  expect(codes([consumer(true, { ...owner, id: "typo" }), provider])).toContain("extension_navigation_owner_missing");
  expect(codes([consumer(true, owner, { kind: "view", id: "missing" })])).toContain("extension_view_reference_missing");
});
