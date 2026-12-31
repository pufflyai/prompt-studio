import { expect, test } from "bun:test";
import type { NavigationTarget } from "@pstdio/sdk/extensions";
import { createForm, remove, showCreate, showDelete, showRename } from "./actions";

test("creating a workspace keeps the provider's values and the resource it was started from", async () => {
  const created: unknown[] = [];
  const targets: NavigationTarget[] = [];
  const context = {
    project: { id: "project" },
    workspaces: {
      create: async (input: unknown) => {
        created.push(input);
        return { id: "workspace", projectId: "project" };
      },
    },
    events: { emit: async () => {} },
    navigation: { open: (target: NavigationTarget) => targets.push(target) },
  } as unknown as Parameters<typeof createForm.run>[0];
  const anchors = [{ type: "ticket", id: "ticket" }];
  await createForm.run(context, {
    workspace: { providerId: "pstdio.worktree", params: { base: "main" } },
    anchors,
    shorthandBase: "PS-1",
  });
  expect(created).toEqual([
    { providerId: "pstdio.worktree", params: { base: "main" }, anchors, shorthandBase: "PS-1" },
  ]);
  expect(targets).toMatchObject([{ kind: "page", resource: { id: "workspace" } }]);
});

test("renaming a workspace takes its new name from the host's dialog and stays where it was opened", async () => {
  expect(showRename).toMatchObject({ resourceMutation: { kind: "rename", labelParam: "name" } });
  const renamed: unknown[] = [];
  const context = {
    project: { id: "project" },
    workspaces: {
      get: async () => ({ id: "workspace", projectId: "project" }),
      rename: async (...input: unknown[]) => {
        renamed.push(input);
        return { id: "workspace", projectId: "project" };
      },
    },
    events: { emit: async () => {} },
  } as unknown as Parameters<typeof showRename.run>[0];
  await showRename.run(context, { id: "workspace", name: "Next" });
  // A list row sends its resource, which holds the only id the host knows for it.
  expect(showRename.params?.id).not.toHaveProperty("required", true);
  await showRename.run({ ...context, resource: { type: "workspace", id: "row" } } as typeof context, { name: "Last" });
  expect(renamed).toEqual([
    ["workspace", { name: "Next" }],
    ["row", { name: "Last" }],
  ]);
});

test("folderless projects can choose an installed remote workspace provider", async () => {
  const targets: NavigationTarget[] = [];
  const context = {
    workspaces: {
      getDefault: async () => null,
      listProviders: async () => [{ id: "example.cloud.workspace-type.remote", label: "Cloud", params: {} }],
    },
    navigation: { open: (target: NavigationTarget) => targets.push(target) },
  } as unknown as Parameters<typeof showCreate.run>[0];
  await showCreate.run(context, {});
  expect(targets).toEqual([{ kind: "command", target: { command: createForm.ref, params: {} } }]);
});

test("deleting a workspace refreshes navigation without replacing another open resource", async () => {
  const targets: NavigationTarget[] = [];
  const deleted: string[] = [];
  const changes: unknown[] = [];
  const context = {
    project: { id: "project" },
    resource: { type: "workspace", id: "workspace", extensionId: "pstdio", projectId: "project" },
    workspaces: {
      get: async (id: string) => {
        if (id !== "workspace") throw new Error("Workspace not found");
        return { id, projectId: "project", capabilities: { delete: true } };
      },
      delete: async (id: string) => {
        deleted.push(id);
      },
    },
    events: {
      emit: async (event: unknown) => {
        changes.push(event);
      },
    },
    navigation: { open: (target: NavigationTarget) => targets.push(target) },
  } as unknown as Parameters<typeof remove.run>[0];
  await remove.run(context, { id: "workspace", confirmed: true });
  expect(deleted).toEqual(["workspace"]);
  expect(changes).toHaveLength(1);
  expect(targets).toEqual([]);
  await showDelete.run(context, {});
  expect(deleted).toEqual(["workspace", "workspace"]);
  expect(changes).toHaveLength(2);
  expect(targets).toEqual([]);
});
