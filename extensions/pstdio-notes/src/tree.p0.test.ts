import { expect, test } from "bun:test";
import { createMemoryStorage as createIdStorage } from "@pstdio/sdk/testing";
import extension from "../extension";
import { createFolder, moveNote } from "./folders";
import { createNote } from "./notes";
import { createNotesMount } from "./test-mount";

const notesTree = extension.views.find((view) => view.id === "note-list")?.body;
if (notesTree?.kind !== "tree") throw new Error("Expected the notes tree");
const readTree = async (ctx: unknown) => {
  const [group] = await notesTree.body(ctx as never, { renderer: { rendererId: "note-list" } });
  const { children = [], actions = [], ...root } = group.nodes[0];
  return { ...root, children, actions };
};
const coreIds = createIdStorage().ids;

test("builds notes and folders from one listing without probing missing sidecars", async () => {
  const mount = createNotesMount();
  const folder = await createFolder(mount, "ideas", "Ideas");
  await mount.writeText("older/content.md", "Legacy body");
  await mount.writeText("older/title.txt", "Older note");
  await moveNote(mount, "older", folder.id);
  await createNote(mount, "newer", "Loose note");
  await mount.writeText(".order.json", JSON.stringify(["older", "newer"]));
  let lists = 0;
  const root = await readTree({
    artifacts: {
      mount: () => ({
        ...mount,
        list: (pattern?: string) => {
          lists++;
          return mount.list(pattern);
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
  });
  expect(lists).toBe(1);
  expect(root.children.find((row) => row.id === `folder:${folder.id}`)).toMatchObject({
    label: "Ideas",
    children: [{ id: "older", label: "Older note" }],
  });
  expect(root.children.find((row) => row.id === "newer")).toMatchObject({ label: "Loose note" });
});

test("lists notes from a local project workspace without repository context", async () => {
  const mount = createNotesMount();
  const note = await createNote(mount, coreIds.create(), "Folder notes");
  const root = await readTree({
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
  });
  expect(root.children).toMatchObject([
    {
      id: note.id,
      label: "Folder notes",
      resource: { type: "note", id: note.id, extensionId: "pstdio.notes", projectId: "notes-project" },
    },
  ]);
  expect(root.actions[0].disabled).toBe(false);
  expect(root.actions[1]).toMatchObject({
    inputPresentation: { kind: "inline", field: "title", placement: "child" },
  });
  expect(root).toMatchObject({
    contextMenuActions: [{ inputPresentation: { kind: "inline", field: "title", placement: "child" } }],
  });
  expect(root.children[0]).toMatchObject({
    contextMenuActions: [
      {
        params: { noteId: note.id },
        inputPresentation: { kind: "inline", field: "title", placement: "replace" },
      },
    ],
  });
  const opened = root.children[0];
  expect(opened.target).toHaveProperty("resource", opened.resource);
});

test("unavailable files do not load a note mount", async () => {
  const root = await readTree({
    artifacts: {
      mount: () => {
        throw new Error("Files unavailable");
      },
    },
    workspaces: {
      getDefault: async () => ({
        execution_kind: "local",
        provider_state: "ready",
        root_path: "/notes",
        provider_capabilities_json: { files: "none" },
      }),
    },
  });
  expect(root.children).toEqual([]);
  expect(root.actions[0].disabled).toBe(true);
});

test("read-only files remain readable without offering note mutations", async () => {
  const mount = createNotesMount();
  const note = await createNote(mount, coreIds.create(), "Read-only note");
  const root = await readTree({
    artifacts: { mount: () => mount },
    workspaces: {
      getDefault: async () => ({
        execution_kind: "local",
        provider_state: "ready",
        root_path: "/notes",
        provider_capabilities_json: { files: "read" },
      }),
    },
  });
  expect(root.children).toMatchObject([{ id: note.id }]);
  expect(root.actions[0].disabled).toBe(true);
  expect(root.children[0]).toMatchObject({ resource: { metadata: { writable: false } } });
  const opened = root.children[0];
  expect(opened.target).toHaveProperty("resource", opened.resource);
});

test("remote-only projects do not read local note files", async () => {
  const root = await readTree({
    artifacts: {
      mount: () => {
        throw new Error("No local target");
      },
    },
    workspaces: { getDefault: async () => ({ execution_kind: "remote", root_path: null }) },
  });
  expect(root.children).toEqual([]);
  expect(root.actions[0].disabled).toBe(true);
});

test.each([
  { provider_state: "provisioning" },
  { initializing: true },
  { setup_error: "Setup failed" },
])("unready workspace %j does not load a note mount", async (state) => {
  const root = await readTree({
    artifacts: {
      mount: () => {
        throw new Error("Workspace unavailable");
      },
    },
    workspaces: {
      getDefault: async () => ({
        execution_kind: "local",
        provider_state: "ready",
        root_path: "/notes",
        provider_capabilities_json: { files: "write" },
        ...state,
      }),
    },
  });
  expect(root.children).toEqual([]);
  expect(root.actions[0].disabled).toBe(true);
});
