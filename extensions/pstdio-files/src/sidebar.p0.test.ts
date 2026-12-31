import { expect, test } from "bun:test";
import type { ExtensionWorkspace } from "@pstdio/sdk/extensions";
import extension from "../extension";

const sidebar = extension.views.find((view) => view.id === "sidebar")?.body;
if (sidebar?.kind !== "tree") throw new Error("Expected the sidebar view");

const workspace: ExtensionWorkspace = {
  id: "default",
  name: "Project",
  isDefault: true,
  executionKind: "local",
  providerState: "ready",
  capabilities: { files: "write", diff: false, delete: false, merge: false, rebase: false },
};
const nodes = async (current?: ExtensionWorkspace) => {
  const ctx = { project: { id: "project" }, workspaces: { getDefault: async () => current } };
  const sections = await sidebar.body(ctx as never, { renderer: { rendererId: "sidebar" } });
  return sections[0]!.nodes;
};

test("the Files parent page uses the same localized title as its navigation item", async () => {
  const label = (await nodes(workspace)).find((node) => node.id === "files")?.label;
  expect(label).toBeObject();
  expect(extension.pages.find((page) => page.id === "folders")?.title).toEqual(label);
});

test("Files opens the local project tree and retains folder selection before setup", async () => {
  expect((await nodes(workspace)).find((node) => node.id === "files")?.target).toMatchObject({
    kind: "page",
    page: { id: "files", extensionId: "pstdio.files" },
  });
  expect((await nodes()).find((node) => node.id === "files")?.target).toMatchObject({ kind: "command" });
});

test("Files is unavailable when the default workspace cannot expose project files", async () => {
  expect((await nodes({ ...workspace, executionKind: "remote" })).map((node) => node.id)).toEqual([]);
  expect(
    (await nodes({ ...workspace, capabilities: { ...workspace.capabilities!, files: "none" } })).map((node) => node.id),
  ).toEqual([]);
  expect(
    (await nodes({ ...workspace, device: { ownerId: "owner", id: "other", name: "Other" } })).map((node) => node.id),
  ).toEqual([]);
});
