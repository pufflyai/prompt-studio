import { expect, test } from "bun:test";
import {
  defineExtension,
  defineNavigationItem,
  definePage,
  defineView,
  packageAsset,
  type TabsViewBody,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Include, Tab, Tabs } from "@pstdio/sdk/extensions/components";
import { workbenchExtensionMetadataSchema } from "pst-api-contracts";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { defineView as defineHostView } from "../../test-utils/host-format";
import { createWorkbenchExtensionMetadata } from "../../workbench/metadata/workbench-extension-metadata";
import { collectConventionDiagnostics } from "../conventions";
import type { LoadedExtensionSource } from "../loader";
import { normalizeExtensionSources } from "./index";

const normalize = (definition: LoadedExtensionSource["definition"]) =>
  normalizeExtensionSources([
    {
      packagePath: "/lab",
      sourcePath: "/lab/extension.ts",
      sourceKind: "local_path",
      manifest: {
        id: "acme.lab",
        name: "lab",
        publisher: "acme",
        version: "1.0.0",
        main: "./extension.ts",
        enginesPstdio: `^${EXTENSION_API_VERSION}`,
      },
      definition,
    },
  ]);
const logs = defineView({
  id: "logs",
  title: "Logs",
  body: { kind: "webview", entry: packageAsset("./logs.tsx", import.meta.url) },
});

test("a page with tabs reaches the host with the views and the link to one of them", () => {
  const cloud = defineView({
    id: "cloud",
    title: "Cloud",
    body: {
      kind: "composed",
      render: () => (
        <Tabs default="logs">
          <Tab id="logs" title="Machine logs" icon="scroll">
            <Include view={logs} />
          </Tab>
        </Tabs>
      ),
    },
  });
  const page = definePage({
    id: "cloud",
    title: "Cloud",
    path: "cloud",
    mode: workbenchModes.project,
    view: cloud.ref,
  });
  const link = defineNavigationItem({
    id: "logs",
    owner: workbenchModes.project,
    label: "Logs",
    action: { kind: "page", page: page.ref, tab: "logs" },
  });
  const runtime = normalize(defineExtension({ views: [cloud], pages: [page], navigationItems: [link] }));
  expect(runtime.diagnostics).toEqual([]);
  expect(collectConventionDiagnostics(runtime)).toEqual([]);
  const metadata = workbenchExtensionMetadataSchema.parse(
    JSON.parse(JSON.stringify(createWorkbenchExtensionMetadata({ runtime }))),
  );
  expect(metadata.views.find((view) => view.localId === "cloud")?.body).toEqual({
    kind: "tabs",
    default: "logs",
    tabs: [
      {
        id: "logs",
        title: "Machine logs",
        icon: "scroll",
        view: { kind: "view", id: "logs", extensionId: "acme.lab" },
      },
    ],
  });
  expect(metadata.pages[0].main).toMatchObject({ kind: "view", presentation: "page" });
  expect(metadata.navigationItems[0].action).toMatchObject({ kind: "page", tab: "logs" });
});

const tab = { id: "logs", title: "Logs", view: logs.ref };
test.each<[string, TabsViewBody, string]>([
  ["the same id twice", { kind: "tabs", tabs: [tab, tab] }, "views.cloud.body.tabs.1.id"],
  ["an unknown default", { kind: "tabs", tabs: [tab], default: "files" }, "views.cloud.body.default"],
])("a view whose tabs have %s is reported", (_name, body, fieldPath) => {
  const { diagnostics } = normalize({ views: [logs as never, defineHostView({ id: "cloud", title: "Cloud", body })] });
  expect(diagnostics).toEqual([
    expect.objectContaining({ code: "invalid_view", metadata: expect.objectContaining({ fieldPath }) }),
  ]);
});

test("a tab of an unknown view is reported", () => {
  const body: TabsViewBody = { kind: "tabs", tabs: [{ ...tab, view: { kind: "view", id: "missing" } }] };
  const runtime = normalize({ views: [defineHostView({ id: "cloud", title: "Cloud", body })] });
  expect(collectConventionDiagnostics(runtime)).toEqual([
    expect.objectContaining({
      code: "extension_view_reference_missing",
      metadata: { contributionId: "acme.lab.view.cloud", failedReference: "acme.lab.view.missing" },
    }),
  ]);
});

test("an absent optional tab provider leaves the owning view usable", () => {
  const body: TabsViewBody = {
    kind: "tabs",
    tabs: [
      {
        id: "files",
        title: "Files",
        view: { kind: "view", extensionId: "other.files", id: "browser" },
        optionalView: true,
      },
      tab,
    ],
  };
  const runtime = normalize({ views: [logs as never, defineHostView({ id: "cloud", title: "Cloud", body })] });
  expect(runtime.diagnostics).toEqual([]);
  expect(collectConventionDiagnostics(runtime)).toEqual([]);
  expect(runtime.views.find((view) => view.localId === "cloud")?.contribution.body).toMatchObject({
    tabs: [{ id: "logs" }],
  });
});
