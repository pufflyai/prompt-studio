import { expect, test } from "bun:test";
import {
  defineExtension,
  definePage,
  definePlacement,
  defineResourceKind,
  defineView,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { workbenchExtensionMetadataSchema } from "pst-api-contracts";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { normalizeExtensionSources } from "../../runtime/normalize";
import { createWorkbenchExtensionMetadata } from "./workbench-extension-metadata";

const mode = workbenchModes.project;
const parcel = defineResourceKind({ id: "parcel", label: "Parcel" });
const view = defineView({
  id: "parcel",
  title: "Parcel",
  body: { kind: "webview", entry: packageAsset("./parcel.tsx", "file:///fake/lab/") },
});
const list = { ...view, id: "list", ref: { ...view.ref, id: "list" } };
const home = definePage({ id: "home", title: "Home", path: "home", mode, view: view.ref });
const page = definePage({
  id: "parcel",
  title: "Parcel",
  path: "parcel",
  mode,
  parent: home.ref,
  resource: { kinds: [parcel.ref] },
  view: view.ref,
});
const panel = (id: string, region: "main" | "side" | "secondary" = "side") =>
  definePlacement({
    id,
    mode,
    region,
    item: { kind: "binding", binding: { kinds: [parcel.ref], view: view.ref } },
  });
const metadataOf = (input: { pages: (typeof page)[]; placements: object[] }) => {
  const runtime = normalizeExtensionSources([
    {
      packagePath: "/fake/lab",
      sourcePath: "/fake/lab/extension.ts",
      sourceKind: "local_path",
      manifest: {
        id: "example.lab",
        name: "lab",
        publisher: "example",
        version: "1.0.0",
        main: "./extension.ts",
        enginesPstdio: `^${EXTENSION_API_VERSION}`,
      },
      definition: defineExtension({
        resourceKinds: [parcel],
        views: [view, list],
        pages: [home, ...input.pages],
        placements: input.placements as ReturnType<typeof panel>[],
      }),
    },
  ]);
  expect(runtime.diagnostics).toEqual([]);
  return workbenchExtensionMetadataSchema.parse(
    JSON.parse(JSON.stringify(createWorkbenchExtensionMetadata({ runtime }))),
  );
};
const panelViews = (input: Parameters<typeof metadataOf>[0]) =>
  metadataOf(input).pages.map((record) => [record.localId, record.panelView?.id]);

test("a page is linked to the only panel that shows its kind of resource", () => {
  expect(panelViews({ pages: [page], placements: [panel("details")] })).toEqual([
    ["home", undefined],
    ["parcel", "details"],
  ]);
});

test("a page is not linked when the panel is unclear, in Main, or named by another page", () => {
  const unlinked = ["parcel", undefined];
  expect(panelViews({ pages: [page], placements: [panel("details"), panel("notes")] })).toContainEqual(unlinked);
  expect(panelViews({ pages: [page], placements: [panel("details", "main")] })).toContainEqual(unlinked);
  const details = panel("details");
  const named = { ...page, id: "named", path: "named", ref: { ...page.ref, id: "named" }, panelView: details.ref };
  expect(panelViews({ pages: [page, named], placements: [details] })).toEqual([
    ["home", undefined],
    unlinked,
    ["named", "details"],
  ]);
});

test("a panel that several pages could use belongs to the page with the same view", () => {
  const requests = { ...page, id: "requests", path: "requests", ref: { ...page.ref, id: "requests" } };
  const other = { ...requests, main: { ...requests.main, view: list.ref } };
  const linksOf = (pages: (typeof page)[]) => panelViews({ pages, placements: [panel("details")] }).slice(1);
  expect(linksOf([other, page])).toEqual([
    ["requests", undefined],
    ["parcel", "details"],
  ]);
  expect(linksOf([requests, page])).toEqual([
    ["requests", undefined],
    ["parcel", undefined],
  ]);
});

test("an installed extension can still send the removed cardinality of a panel", () => {
  const details = panel("details");
  const installed = {
    ...details,
    item: { kind: "binding", binding: { ...details.item.binding, cardinality: "one" } },
  };
  expect(metadataOf({ pages: [], placements: [installed] }).placements[0]?.item).toEqual({
    kind: "binding",
    binding: {
      kinds: [{ kind: "resource-kind", extensionId: "example.lab", id: "parcel" }],
      view: { kind: "view", extensionId: "example.lab", id: "parcel" },
    },
  });
});
