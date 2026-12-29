import { describe, expect, test } from "bun:test";
import { defineResourceKind, packageAsset, workbenchModes } from "@pstdio/sdk/extensions";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { defineExtension, definePage, defineView } from "../../test-utils/host-format";
import type { LoadedExtensionSource } from "../loader";
import { normalizeExtensionSources } from "./index";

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
describe("page content validation", () => {
  test("requires a valid Main presentation and reports its declaration path", () => {
    // @ts-expect-error JavaScript extensions can omit a required field
    const page = definePage({
      id: "missing-main",
      title: "Missing",
      path: "missing-main",
      mode: workbenchModes.project,
      slots: [],
    });
    const diagnostics = diagnosticsFor(defineExtension({ views: [pageView], pages: [page] }));
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      extensionId: "pstdio.lab",
      metadata: { contributionId: "missing-main", fieldPath: "pages.missing-main.main" },
    });
    expect(diagnostics[0]?.message).toContain("expected");
  });
  test("requires a parent on a resource page", () => {
    const page = definePage({
      id: "orphan",
      title: "Orphan",
      path: "orphan",
      mode: workbenchModes.project,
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
    const diagnostics = diagnosticsFor(
      defineExtension({ views: [resourceView], resourceKinds: [ticketKind], pages: [page] }),
    );
    expect(diagnostics.filter((diagnostic) => diagnostic.code === "extension_page_main_invalid")).toHaveLength(1);
  });
});
describe("page identity and hierarchy validation", () => {
  test("rejects reserved, malformed, and duplicate page paths", () => {
    const makePage = (id: string, path: string) =>
      definePage({
        id,
        title: id,
        path,
        mode: workbenchModes.project,
        main: {
          kind: "view",
          view: pageView.ref,
          cardinality: "one",
        },
        slots: [],
      });
    const diagnostics = diagnosticsFor(
      defineExtension({
        views: [pageView],
        pages: [
          makePage("reserved", "sessions"),
          makePage("bad", "Bad Path"),
          makePage("a", "tools"),
          makePage("b", "tools"),
        ],
      }),
    );
    expect(diagnostics.filter((diagnostic) => diagnostic.code === "extension_page_path_invalid")).toHaveLength(3);
  });
  test("rejects page ids reserved by the host", () => {
    const page = definePage({
      id: "sessions",
      title: "Sessions replacement",
      path: "sessions-replacement",
      mode: workbenchModes.project,
      main: {
        kind: "view",
        view: pageView.ref,
        cardinality: "one",
      },
      slots: [],
    });
    const diagnostics = diagnosticsFor(defineExtension({ views: [pageView], pages: [page] }));
    expect(diagnostics.filter((diagnostic) => diagnostic.code === "extension_page_id_reserved")).toHaveLength(1);
  });
  test("validates page parents and detects own-extension cycles", () => {
    const first = definePage({
      id: "first",
      title: "First",
      path: "first",
      mode: workbenchModes.project,
      parent: { kind: "page", id: "second" },
      main: {
        kind: "view",
        view: pageView.ref,
        cardinality: "one",
      },
      slots: [],
    });
    const second = definePage({
      id: "second",
      title: "Second",
      path: "second",
      mode: workbenchModes.project,
      parent: first.ref,
      main: {
        kind: "view",
        view: pageView.ref,
        cardinality: "one",
      },
      slots: [],
    });
    const diagnostics = diagnosticsFor(defineExtension({ views: [pageView], pages: [first, second] }));
    expect(diagnostics.filter((diagnostic) => diagnostic.code === "extension_page_parent_cycle")).toHaveLength(1);
  });
  test("rejects an unknown host page parent", () => {
    const page = definePage({
      id: "child",
      title: "Child",
      path: "child",
      mode: workbenchModes.project,
      parent: { extensionId: "pstdio", kind: "page", id: "missing" },
      main: {
        kind: "view",
        view: pageView.ref,
        cardinality: "one",
      },
      slots: [],
    });
    const diagnostics = diagnosticsFor(defineExtension({ views: [pageView], pages: [page] }));
    expect(diagnostics.filter((diagnostic) => diagnostic.code === "extension_page_missing")).toHaveLength(1);
  });
});

test("ordinary publishers can own workspace page names", () => {
  const pages = ["workspaces", "workspace"].map((id) =>
    definePage({
      id,
      title: id,
      path: id,
      mode: workbenchModes.project,
      main: { kind: "view", view: pageView.ref, cardinality: "one" },
      slots: [],
    }),
  );
  const input = source(defineExtension({ views: [pageView], pages }));
  input.manifest = { ...input.manifest, id: "alice.files", publisher: "alice", name: "files" };
  const result = normalizeExtensionSources([input]);
  expect(result.diagnostics).toEqual([]);
  expect(result.pages.map((page) => page.extensionId)).toEqual(["alice.files", "alice.files"]);
});
