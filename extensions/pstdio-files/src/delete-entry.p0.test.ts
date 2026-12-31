import { expect, test } from "bun:test";
import type { NavigationTarget } from "@pstdio/sdk/extensions";
import { showDeleteEntry } from "./delete-entry";

test("deleting a file without the host's confirmation deletes nothing", async () => {
  const context = {
    project: { id: "project" },
    resource: { type: "workspace", id: "workspace" },
    workspaces: { get: async () => ({ id: "workspace", projectId: "project" }) },
  } as unknown as Parameters<typeof showDeleteEntry.run>[0];
  await expect(showDeleteEntry.run(context, { path: "other.md" })).rejects.toThrow("Confirm deleting this entry.");
});

test("file deletion uses host confirmation and deletes only after explicit consent", async () => {
  expect(showDeleteEntry).toMatchObject({
    confirmation: { kind: "delete", confirmedParam: "confirmed", subjectParam: "path" },
  });
  const deleted: string[] = [];
  const targets: NavigationTarget[] = [];
  const context = {
    project: { id: "project" },
    resource: { type: "workspace", id: "workspace", metadata: { workspaceFilePath: "selected.md" } },
    workspaces: {
      get: async () => ({ id: "workspace", projectId: "project" }),
      deleteEntry: async (_id: string, path: string) => {
        deleted.push(path);
      },
    },
    events: { emit: async () => {} },
    navigation: { open: (target: NavigationTarget) => targets.push(target) },
  } as unknown as Parameters<typeof showDeleteEntry.run>[0];
  await showDeleteEntry.run(context, { path: "other.md", confirmed: true });
  expect(deleted).toEqual(["other.md"]);
  expect(targets).toMatchObject([{ kind: "page", resource: { metadata: { workspaceFilePath: "selected.md" } } }]);
});
