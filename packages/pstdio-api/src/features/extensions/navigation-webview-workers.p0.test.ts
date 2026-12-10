import { expect, test } from "bun:test";
import type { WorkbenchExtensionMetadata } from "pstdio-api-contracts";
import { navigationWebviewOwners } from "./navigation-webview-workers";

type Metadata = Pick<WorkbenchExtensionMetadata, "navigationItems" | "pages" | "views" | "placements">;
const ref = <K extends "view" | "page" | "placement">(id: string, kind: K, extensionId = "example.tool") => ({
  extensionId,
  id,
  kind,
});
const mode = { extensionId: "pstdio", kind: "mode", id: "project" } as const;
const view = (name: string, extensionId = "example.tool"): Metadata["views"][number] => ({
  id: `${extensionId}.view.${name}`,
  localId: name,
  extensionId,
  title: name,
  body: {
    kind: "webview",
    webview: {
      entry: { kind: "package-asset", path: "./view.ts", baseUrl: "file:///fixture/" },
      runtimeUrl: "/runtime",
      moduleUrl: "/module",
    },
  },
});
const page = (name: string, main: Metadata["pages"][number]["main"]): Metadata["pages"][number] => ({
  id: `example.tool.page.${name}`,
  localId: name,
  extensionId: "example.tool",
  title: name,
  path: name,
  mode,
  main,
  slots: [],
});
const navigate = (action: Metadata["navigationItems"][number]["action"]): Metadata["navigationItems"][number] => ({
  id: "navigation",
  extensionId: "example.tool",
  owner: mode,
  slot: "content",
  label: "Open",
  action,
});

test("navigation follows page defaults, placement panels and page slots to their webview owners", () => {
  const metadata: Metadata = {
    navigationItems: [
      navigate({
        kind: "compound",
        targets: [
          { kind: "page", page: ref("group", "page") },
          { kind: "panel", panel: ref("panel", "placement") },
          { kind: "panel", panel: { kind: "page-slot", page: ref("home", "page"), id: "detail" } },
        ],
      }),
    ],
    pages: [
      page("group", { kind: "group", default: ref("home", "page") }),
      {
        ...page("home", { kind: "view", view: ref("main", "view"), cardinality: "one" }),
        slots: [
          {
            id: "detail",
            region: "side",
            item: { kind: "view", view: ref("detail", "view", "example.detail"), presence: "open" },
          },
        ],
      },
    ],
    placements: [
      {
        id: "example.tool.placement.panel",
        localId: "panel",
        extensionId: "example.tool",
        mode,
        region: "main",
        item: { kind: "view", view: ref("panel", "view", "example.panel"), presence: "open" },
      },
    ],
    views: [
      view("main"),
      view("panel", "example.panel"),
      view("detail", "example.detail"),
      view("hidden", "other.hidden"),
    ],
  };
  expect([...navigationWebviewOwners(metadata)].sort()).toEqual(
    ["example.tool", "example.panel", "example.detail"].sort(),
  );
  metadata.navigationItems = [
    navigate({ kind: "panel", panel: { kind: "page-slot", page: ref("home", "page"), id: "detail" } }),
  ];
  expect([...navigationWebviewOwners(metadata)]).toEqual(["example.detail"]);
  metadata.pages[1]!.main = {
    kind: "view",
    view: ref("main", "view"),
    cardinality: "one",
    empty: ref("empty", "view", "example.empty"),
  };
  metadata.views.push(view("empty", "example.empty"));
  metadata.navigationItems = [navigate({ kind: "dialog", page: ref("home", "page") })];
  expect([...navigationWebviewOwners(metadata)].sort()).toEqual(
    ["example.tool", "example.empty", "example.detail"].sort(),
  );
  metadata.navigationItems = [
    navigate({
      kind: "viewer",
      operation: "replace",
      page: ref("home", "page"),
      resource: { projectId: "project", extensionId: "example.tool", type: "document", id: "one" },
    }),
  ];
  expect([...navigationWebviewOwners(metadata)].sort()).toEqual(
    ["example.tool", "example.empty", "example.detail"].sort(),
  );
});
