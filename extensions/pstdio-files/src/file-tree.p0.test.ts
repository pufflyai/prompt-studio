import { expect, test } from "bun:test";
import extension from "../extension";

test.each([
  { view: undefined, diff: false, page: "files", owner: "pstdio.files" },
  { view: undefined, diff: false, page: "files", owner: "pstdio.workspaces", alias: true },
  { view: "folder", diff: false, page: "folder", owner: "pstdio.workspaces" },
  { view: "folder", diff: true, page: "workspace", owner: "pstdio.workspaces" },
])("workspace files target $owner/$page and ignored entries stay navigable", async ({
  view,
  diff,
  page,
  owner,
  alias,
}) => {
  const body = extension.views.find((view) => view.id === "file-tree")?.body;
  if (body?.kind !== "tree" || !body.children) throw new Error("Expected the file tree");
  const ctx = {
    project: { id: "project" },
    workspaces: {
      get: async () => ({
        id: "workspace",
        projectId: "project",
        rootPath: "/project",
        isDefault: !diff,
        executionKind: "local",
        providerState: "ready",
        capabilities: { files: "write", diff },
      }),
      listFiles: async () => ({
        entries: [
          { path: "debug.log", name: "debug.log", type: "file", git_ignored: true },
          { path: "README.md", name: "README.md", type: "file" },
        ],
      }),
    },
  } as never;
  const renderer = {
    rendererId: alias ? "pstdio.workspaces.view.file-tree" : "pstdio.files.view.file-tree",
    resource: { type: "workspace", id: "workspace" },
    ...(view ? { pageParams: { "workspace-view": view } } : {}),
  };
  const sections = await body.body(ctx, { renderer });
  const children = await body.children(ctx, { renderer, node: { id: "folder", label: "folder" } });
  for (const nodes of [sections[0]!.nodes, children]) {
    expect(nodes[0]).toMatchObject({ tone: "muted", target: { kind: "page", page: { id: page, extensionId: owner } } });
    if (diff) expect(nodes[0]).toMatchObject({ target: { params: { comparison: "current" } } });
    expect(nodes[0]).not.toMatchObject({ disabled: true });
    expect(nodes[1]).not.toMatchObject({ tone: "muted" });
  }
});
