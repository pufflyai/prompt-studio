import { expect, test } from "bun:test";
import { createMemoryStorage as createIdStorage } from "@pstdio/sdk/testing";
import { createNote, renameNote, writeNote } from "./notes";
import { noteResources } from "./resources";
import { createNotesMount } from "./test-mount";

const coreIds = createIdStorage().ids;

test("searches existing notes by title and content and opens their resource page", async () => {
  const mount = createNotesMount();
  const note = await createNote(mount, coreIds.create());
  await writeNote(mount, note.id, "# Research plan\nDiscuss sidebar accessibility");
  const ctx = {
    extensionId: "pstdio.notes",
    projectId: "notes-project",
    artifacts: { mount: () => mount },
    workspaces: {
      getDefault: async () => ({
        execution_kind: "local",
        provider_state: "ready",
        root_path: "/notes",
        provider_capabilities_json: { files: "write" },
      }),
    },
  } as never;
  const query = { query: "ACCESSIBILITY", limit: 10 } as never;
  expect(await noteResources.query(ctx, query)).toMatchObject({
    items: [
      {
        id: note.id,
        label: "Research plan",
        target: {
          kind: "page",
          page: { kind: "page", id: "note" },
          resource: { type: "note", id: note.id, extensionId: "pstdio.notes", projectId: "notes-project" },
        },
      },
    ],
  });
  await renameNote(mount, note.id, "Team decisions");
  expect(await noteResources.query(ctx, { query: "team", limit: 1 } as never)).toMatchObject({
    items: [{ label: "Team decisions" }],
  });
  await mount.delete(note.id);
  expect(await noteResources.query(ctx, query)).toEqual({ items: [] });
});

test("searches notes from one listing and reads each note once", async () => {
  const mount = createNotesMount();
  await createNote(mount, "plan", "Research plan");
  await writeNote(mount, "plan", "Discuss sidebar accessibility");
  await mount.writeText("legacy/content.md", "Legacy body");
  await mount.writeText("legacy/title.txt", "Legacy note");
  let lists = 0;
  const reads = new Map<string, number>();
  const ctx = {
    extensionId: "pstdio.notes",
    projectId: "notes-project",
    artifacts: {
      mount: () => ({
        ...mount,
        list: (pattern?: string) => {
          lists++;
          return mount.list(pattern);
        },
        readText: (path: string) => {
          reads.set(path, (reads.get(path) ?? 0) + 1);
          return mount.readText(path);
        },
        exists: (path: string) => {
          throw new Error(`Unexpected file existence check: ${path}`);
        },
      }),
    },
    workspaces: {
      getDefault: async () => ({
        execution_kind: "local",
        provider_state: "ready",
        root_path: "/notes",
        provider_capabilities_json: { files: "write" },
      }),
    },
  } as never;

  expect(await noteResources.query(ctx, { query: "accessibility", limit: 10 } as never)).toMatchObject({
    items: [{ id: "plan", label: "Research plan" }],
  });
  expect(lists).toBe(1);
  expect([...reads.values()].every((count) => count === 1)).toBe(true);
  expect(await noteResources.query(ctx, { query: "legacy", limit: 10 } as never)).toMatchObject({
    items: [{ id: "legacy", label: "Legacy note" }],
  });
});
