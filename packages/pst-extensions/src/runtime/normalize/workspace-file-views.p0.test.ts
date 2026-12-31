import { expect, test } from "bun:test";
import { definePage, workbenchModes, workspaceViews } from "@pstdio/sdk/extensions";
import { defineView } from "../../test-utils/host-format";
import { collectConventionDiagnostics } from "../conventions";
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
    enginesPstdio: "^0.7.0",
  },
  definition,
});

const changes = defineView({ id: "changes", title: "Changes", body: { kind: "tree", body: async () => [] } });
const workspace = source("workspaces", {
  pages: [
    definePage({
      id: "files",
      title: "Files",
      path: "files",
      mode: workbenchModes.project,
      view: { kind: "view", id: "folder" },
    }),
  ],
  views: [
    changes,
    defineView({ id: "summary", title: "Summary", body: { kind: "tree", body: async () => [] } }),
    defineView({
      id: "folder",
      title: "Folder",
      body: { kind: "tabs", tabs: [{ id: "overview", title: "Workspace", view: { kind: "view", id: "summary" } }] },
    }),
    defineView({
      id: "workspace",
      title: "Workspace",
      body: { kind: "tabs", tabs: [{ id: "changes", title: "Changes", view: changes.ref }] },
    }),
  ],
});
const files = source("files", {
  views: [
    defineView({
      id: "file",
      title: "Files",
      body: { kind: "file", load: async () => ({ fileName: "a", content: "" }) },
    }),
    defineView({ id: "file-tree", title: "Files", body: { kind: "tree", body: async () => [] } }),
  ],
});

test("the public file views follow Files regardless of installation order", () => {
  for (const pair of [[workspace, files], [files, workspace], [workspace], [files]]) {
    const runtime = normalizeExtensionSources(pair);
    expect([...runtime.diagnostics, ...collectConventionDiagnostics(runtime)]).toEqual([]);
    if (pair.includes(workspace)) {
      expect(runtime.pages[0].contribution.main).toMatchObject({
        view: { extensionId: "pstdio.workspaces", id: pair.length === 2 ? "file" : "folder" },
      });
    }
    const tabs = runtime.views.find((view) => view.localId === "workspace")?.contribution.body;
    if (pair.includes(workspace))
      expect(tabs).toMatchObject({
        kind: "tabs",
        tabs:
          pair.length === 2
            ? [{ id: "files", view: { extensionId: "pstdio.files", id: "file" } }, { id: "changes" }]
            : [{ id: "changes" }],
      });
    for (const ref of [workspaceViews.file, workspaceViews.tree]) {
      const records = runtime.views.filter((view) => view.localId === ref.id);
      if (pair.length === 2) {
        expect(records).toHaveLength(2);
        expect(records[0].contribution.body).toBe(records[1].contribution.body);
        expect(records[1].contribution.ref).toEqual(ref);
      } else expect(records.some((view) => view.extensionId === ref.extensionId)).toBe(false);
    }
  }
});

test("folder details give way to Files when both packages are installed", () => {
  for (const pair of [[workspace], [workspace, files], [files, workspace]]) {
    const runtime = normalizeExtensionSources(pair);
    const folder = runtime.views.find((view) => view.localId === "folder")?.contribution.body;
    expect(folder).toMatchObject({
      kind: "tabs",
      tabs: [{ id: pair.includes(files) ? "files" : "overview" }],
    });
  }
});
