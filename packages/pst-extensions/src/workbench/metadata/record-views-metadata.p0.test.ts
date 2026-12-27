import { expect, test } from "bun:test";
import { defineExtension, defineView, EXTENSION_API_VERSION, savedViewsKind } from "@pstdio/sdk/extensions";
import { workbenchExtensionMetadataSchema } from "pst-api-contracts";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { normalizeExtensionSources } from "../../runtime/normalize";
import { createWorkbenchExtensionMetadata } from "./workbench-extension-metadata";

test("native collection metadata retains its extension-owned saved-view kind", () => {
  const views = [
    defineView({
      id: "kanban",
      title: "Board",
      body: { kind: "kanban", views: { kind: "saved-view" }, query: () => ({ rows: [] }) },
    }),
    defineView({
      id: "dataTable",
      title: "Table",
      body: { kind: "dataTable", views: { kind: "saved-view" }, query: () => ({ rows: [] }) },
    }),
    defineView({
      id: "resourceList",
      title: "List",
      body: { kind: "resourceList", views: { kind: "saved-view" }, query: () => ({ rows: [] }) },
    }),
  ];
  const runtime = normalizeExtensionSources([
    {
      extensionApiMode: recordsExtensionApi,
      packagePath: "/fake/record-views",
      sourcePath: "/fake/record-views/extension.ts",
      sourceKind: "local_path",
      manifest: {
        id: "test.record-views",
        publisher: "test",
        name: "record-views",
        version: "1.0.0",
        main: "./extension.ts",
        enginesPstdio: `^${EXTENSION_API_VERSION}`,
      },
      definition: defineExtension({ storage: { kinds: { "saved-view": savedViewsKind } }, views }),
    },
  ]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  expect(metadata.views.map((view) => ({ id: view.id, body: view.body }))).toEqual([
    expect.objectContaining({
      id: "test.record-views.view.kanban",
      body: expect.objectContaining({ views: { kind: "saved-view" } }),
    }),
    expect.objectContaining({
      id: "test.record-views.view.dataTable",
      body: expect.objectContaining({ views: { kind: "saved-view" } }),
    }),
    expect.objectContaining({
      id: "test.record-views.view.resourceList",
      body: expect.objectContaining({ views: { kind: "saved-view" } }),
    }),
  ]);
});
