import { describe, expect, test } from "bun:test";
import {
  defineNavigationItem,
  definePlacement,
  defineResourceKind,
  packageAsset,
  workbenchModes,
  workbenchPages,
} from "@pstdio/sdk/extensions";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { defineExtension, definePage, defineView } from "../../test-utils/host-format";
import type { LoadedExtensionSource } from "../loader";
import { normalizeExtensionSources } from "./index";
import { isRuntimeNavigationTargetAvailable } from "./page-target-validation";

const landing = definePage({
  id: "landing",
  title: "Landing",
  path: "desk",
  mode: workbenchModes.project,
  main: { kind: "panels" },
  slots: [],
});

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
  definition: { ...definition, pages: [landing, ...(definition.pages ?? [])] },
});
const pageView = defineView({
  id: "page",
  title: "Page",
  body: { kind: "webview", entry: packageAsset("./page.tsx", "file:///fake/lab/") },
});
const resourceView = defineView({
  id: "resource",
  title: "Resource",
  body: { kind: "webview", entry: packageAsset("./resource.tsx", "file:///fake/lab/") },
});
const ticketKind = defineResourceKind({
  id: "ticket",
});
const diagnosticsFor = (definition: LoadedExtensionSource["definition"]) =>
  normalizeExtensionSources([source(definition)]).diagnostics;

test("returned resource targets require available pages, panels, parents, and every compound destination", () => {
  const viewer = definePlacement({
    id: "viewer",
    mode: workbenchModes.project,
    region: "side",
    item: { kind: "binding", binding: { kinds: [ticketKind.ref], view: resourceView.ref } },
  });
  const page = definePage({
    id: "resource",
    title: "Resource",
    path: "resource",
    slots: [],
    mode: workbenchModes.project,
    parent: landing.ref,
    resource: { kinds: [ticketKind.ref] },
    main: { kind: "view", view: resourceView.ref, cardinality: "many" },
  });
  const runtime = normalizeExtensionSources([
    source(
      defineExtension({ views: [resourceView], resourceKinds: [ticketKind], placements: [viewer], pages: [page] }),
    ),
  ]);
  const resource = { type: "ticket", id: "ticket", extensionId: "pstdio.lab", projectId: "project" };
  const pageTarget = { kind: "page" as const, page: { ...page.ref, extensionId: "pstdio.lab" }, resource };
  const panelTarget = { kind: "panel" as const, panel: { ...viewer.ref, extensionId: "pstdio.lab" }, resource };
  const missing = { ...panelTarget, panel: { ...panelTarget.panel, id: "missing" } };
  expect(isRuntimeNavigationTargetAvailable(runtime, pageTarget)).toBe(true);
  expect(isRuntimeNavigationTargetAvailable(runtime, panelTarget)).toBe(true);
  expect(isRuntimeNavigationTargetAvailable(runtime, { kind: "compound", targets: [pageTarget, panelTarget] })).toBe(
    true,
  );
  expect(isRuntimeNavigationTargetAvailable(runtime, { kind: "compound", targets: [pageTarget, missing] })).toBe(false);
  expect(
    isRuntimeNavigationTargetAvailable(runtime, {
      ...pageTarget,
      parent: { ...pageTarget, page: { ...pageTarget.page, id: "missing" } },
    }),
  ).toBe(false);
  expect(runtime.diagnostics).toEqual([]);
});
describe("page target validation", () => {
  test("validates page and panel targets against their exact destination", () => {
    const page = definePage({
      id: "tickets",
      title: "Tickets",
      path: "tickets",
      mode: workbenchModes.project,
      parent: landing.ref,
      resource: {
        kinds: [ticketKind.ref],
      },
      main: {
        kind: "view",
        view: resourceView.ref,
        cardinality: "one",
      },
      slots: [],
    });
    const files = definePlacement({
      id: "files",
      mode: workbenchModes.project,
      region: "side",
      item: { kind: "view", view: pageView.ref, presence: "open" },
    });
    const navigationItems = [
      defineNavigationItem({
        id: "bad-page-kind",
        owner: workbenchModes.project,
        slot: "content",
        label: "Bad page",
        action: { kind: "page", page: page.ref, resource: { type: "run", id: "run-1" } },
      }),
      defineNavigationItem({
        id: "bad-panel-resource",
        owner: workbenchModes.project,
        slot: "content",
        label: "Bad panel",
        action: { kind: "panel", panel: files.ref, resource: { type: "ticket", id: "PS-1" } },
      }),
    ];
    const diagnostics = diagnosticsFor(
      defineExtension({
        views: [pageView, resourceView],
        resourceKinds: [ticketKind],
        pages: [page],
        placements: [files],
        navigationItems,
      }),
    );
    expect(diagnostics.filter((diagnostic) => diagnostic.code === "extension_page_target_invalid")).toHaveLength(1);
    expect(diagnostics.filter((diagnostic) => diagnostic.code === "extension_panel_target_invalid")).toHaveLength(1);
  });
  test("accepts host pages and rejects a resource their primary slot does not bind", () => {
    const navigationItems = [
      defineNavigationItem({
        id: "workspace",
        owner: workbenchModes.project,
        slot: "content",
        label: "Workspace",
        action: { kind: "page", page: workbenchPages.session, resource: { type: "session", id: "s-1" } },
      }),
      defineNavigationItem({
        id: "bad-workspace",
        owner: workbenchModes.project,
        slot: "content",
        label: "Bad workspace",
        action: { kind: "page", page: workbenchPages.session, resource: { type: "ticket", id: "PS-1" } },
      }),
    ];
    const diagnostics = diagnosticsFor(defineExtension({ navigationItems }));
    expect(diagnostics.filter((diagnostic) => diagnostic.code === "extension_page_target_invalid")).toHaveLength(1);
  });
});
